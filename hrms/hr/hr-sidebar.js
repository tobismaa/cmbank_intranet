(function () {
    if (document.getElementById('hr-compact-header') || /hr-dashboard\.html$/i.test(location.pathname)) return;
    const s = document.createElement('style');
    s.id = 'hr-compact-header';
    const P = 'body.hr-dashboard-reference.hr-redesign:is(#hrDashboardPage,#hrWorkspacePage) ';
    s.textContent = [
        '.ref-dashboard-wrap{padding-top:8px!important}',
        '.ref-profile-banner{min-height:0!important;padding:10px 18px!important;margin:0 0 10px!important;border-radius:12px!important;gap:12px!important}',
        '.ref-profile-banner::before,.ref-profile-banner::after{display:none!important}',
        '.ref-hero-avatar{width:34px!important;height:34px!important;min-width:34px!important;font-size:12px!important;border-radius:9px!important}',
        '.ref-profile-copy h2{font-size:17px!important;margin:0!important;line-height:1.2!important}',
        '.ref-profile-copy p{margin:2px 0 0!important;font-size:11px!important}',
        '.ref-edit-btn{padding:7px 14px!important;font-size:12px!important;min-height:0!important}',
        '.stats-grid{gap:8px!important;margin:0 0 10px!important}',
        '.stat-card{padding:8px 12px!important;min-height:0!important;gap:10px!important;border-radius:10px!important;box-shadow:none!important}',
        '.stat-icon{width:30px!important;height:30px!important;min-width:30px!important;font-size:15px!important;border-radius:8px!important}',
        '.stat-details h3{font-size:11px!important;margin:0!important}',
        '.stat-value{font-size:17px!important;margin:0!important;line-height:1.15!important}',
        '.stat-label{font-size:10px!important;margin:0!important}',
        '.filters-bar{display:flex!important;flex-wrap:wrap!important;align-items:center!important;gap:8px!important;padding:8px 10px!important}',
        '.filters-bar .search-input{flex:1 1 200px!important;min-width:160px!important;max-width:300px!important;width:auto!important}',
        '.filters-bar .filter-select{flex:0 0 auto!important;width:150px!important;max-width:170px!important}',
        '.filters-bar :is(input,select,button){height:34px!important;min-height:34px!important;padding:5px 10px!important;font-size:12px!important}',
        '.stat-card{border:1px solid transparent!important;border-left:4px solid var(--sc)!important;background:linear-gradient(135deg,var(--sb),#fff 70%)!important;transition:transform .2s,box-shadow .2s!important}',
        '.stat-card:hover{transform:translateY(-2px)!important;box-shadow:0 8px 18px rgba(30,60,45,.14)!important}',
        '.stat-card .stat-icon{background:var(--sc)!important;color:#fff!important}',
        '.stat-card .stat-details h3,.stat-card .stat-value{color:var(--sc)!important}',
        '.stats-grid>.stat-card:nth-child(4n+1){--sc:#1f7a4d;--sb:#e3f1e8}',
        '.stats-grid>.stat-card:nth-child(4n+2){--sc:#2f5f9e;--sb:#e4ecf7}',
        '.stats-grid>.stat-card:nth-child(4n+3){--sc:#8a5a14;--sb:#f6ecd9}',
        '.stats-grid>.stat-card:nth-child(4n+4){--sc:#6a4c93;--sb:#ece6f4}',
        '.approval-stat-card{padding:8px 12px!important;min-height:0!important;border-left:4px solid var(--sc)!important;background:linear-gradient(135deg,var(--sb),#fff 70%)!important}',
        '.approval-stat-card strong{color:var(--sc)!important;font-size:18px!important}',
        '.approval-stats>.approval-stat-card:nth-child(4n+1){--sc:#1f7a4d;--sb:#e3f1e8}',
        '.approval-stats>.approval-stat-card:nth-child(4n+2){--sc:#2f5f9e;--sb:#e4ecf7}',
        '.approval-stats>.approval-stat-card:nth-child(4n+3){--sc:#8a5a14;--sb:#f6ecd9}',
        '.approval-stats>.approval-stat-card:nth-child(4n+4){--sc:#6a4c93;--sb:#ece6f4}',
        '.staff-table-header{padding:6px 12px!important;min-height:0!important;justify-content:flex-end!important;background:transparent!important;border:0!important}',
        '.staff-table-header>div{display:none!important}',
        '.staff-table-header #staffTableCount{background:#e3f1e8!important;color:#1f7a4d!important;border:0!important;font-size:11px!important;padding:2px 10px!important}',
        '.kpi-stat-card{padding:8px 12px!important;min-height:0!important;border-left:4px solid var(--sc)!important;background:linear-gradient(135deg,var(--sb),#fff 70%)!important}',
        '.kpi-stat-card strong{color:var(--sc)!important;font-size:18px!important}',
        '*>.kpi-stat-card:nth-of-type(5n+1){--sc:#1f7a4d;--sb:#e3f1e8}',
        '*>.kpi-stat-card:nth-of-type(5n+2){--sc:#2f5f9e;--sb:#e4ecf7}',
        '*>.kpi-stat-card:nth-of-type(5n+3){--sc:#8a5a14;--sb:#f6ecd9}',
        '*>.kpi-stat-card:nth-of-type(5n+4){--sc:#6a4c93;--sb:#ece6f4}',
        '*>.kpi-stat-card:nth-of-type(5n+5){--sc:#a14a3c;--sb:#f7e6e2}'
    ].map(rule => P + rule).join('\n');
    document.head.appendChild(s);
})();
// hr-sidebar.js
// Renders a single consistent sidebar across all HR pages.

(function () {
    if (window.__hrSidebarRendered) return;
    window.__hrSidebarRendered = true;

    const supportState = {
        modal: null,
        email: '',
        organizationId: null,
        organizationName: '',
        userName: ''
    };
    let hrBadgeRealtimeChannel = null;
    let hrBadgeRefreshTimer = null;
    const hrBadgeCounts = {};

    function getActivePage() {
        try {
            const p = String(window.location.pathname || '').split('/').pop() || '';
            return p.toLowerCase();
        } catch {
            return '';
        }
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

    function renderSharedTopNav() {
        const header = document.querySelector('.hr-staff-layout-dashboard .ref-top-nav');
        if (!header) return;

        const active = getActivePage() || 'hr-dashboard.html';
        const tab = (href, label, badgeId = '') => {
            const badgeHtml = badgeId ? `<span class="nav-badge" data-badge-key="${badgeId}" style="display:none;">0</span>` : '';
            return `<a class="${active === href ? 'active' : ''}" href="${href}">${label}${badgeHtml}</a>`;
        };

        header.dataset.hrSharedNav = 'true';
        header.innerHTML = `
            <button class="menu-button-ref" id="dashboardMenuBtn" type="button" data-hr-menu-toggle data-no-busy="true" aria-label="Open navigation" aria-expanded="false">&#9776;</button>

            <a class="ref-top-brand" href="hr-dashboard.html" aria-label="HR Dashboard"><span class="hr-brand-identity"><span class="hr-brand-monogram" aria-hidden="true">HR</span><span class="hr-brand-label">CMBank HRIS</span></span></a>

            <nav class="ref-top-links nav-menu" aria-label="HR navigation">
                ${tab('hr-dashboard.html', 'Dashboard')}
                ${tab('hr-staff.html', 'Staff')}
                ${tab('hr-roles.html', 'Roles')}
                ${tab('hr-kpi.html', 'KPI Manager', 'badgeKpi')}
                ${tab('hr-deposits.html', 'Deposits Manager')}
                ${tab('hr-approvals.html', 'Approvals', 'badgeHrApprovals')}
                ${tab('hr-leave.html', 'Leave', 'badgeLeave')}
                ${tab('hr-payroll.html', 'Payroll')}
                ${tab('hr-appraisal.html', 'Performance', 'badgeAppraisal')}
                ${tab('hr-settings.html', 'Settings')}
                <a href="../staff/staff-dashboard.html" title="Switch to staff dashboard">Staff View</a>
            </nav>

            <div class="ref-top-icons">
                <a class="ref-icon-circle blue" href="#" id="topNotificationBtn" aria-label="Notifications" title="Notifications">
                    &#128276;
                    <span class="ref-icon-badge" id="topNotificationBadge" style="display:none;">0</span>
                </a>
                <a class="ref-icon-circle green" href="#" data-chat-open="true" aria-label="Messages" title="Messages">
                    &#128172;
                    <span class="ref-icon-badge" data-chat-badge style="display:none;">0</span>
                </a>
                <a class="ref-icon-circle yellow" href="#" aria-label="HR profile"><span>HR</span></a>
                <a class="ref-icon-circle blue logout-button" href="#" id="logout" aria-label="Logout" title="Logout">Logout</a>
            </div>
        `;
        Object.entries(hrBadgeCounts).forEach(([id, count]) => applyBadge(id, count));
        document.dispatchEvent(new Event('dashboard-nav-ready'));
    }

    function bindSharedTopNav() {
        const menuButtons = Array.from(document.querySelectorAll('[data-hr-menu-toggle], .hr-staff-layout-dashboard .menu-button-ref'));
        const setMenuExpanded = (isOpen) => {
            menuButtons.forEach(button => button.setAttribute('aria-expanded', String(isOpen)));
        };

        menuButtons.forEach(menuButton => {
            if (menuButton.dataset.bound === 'true') return;
            menuButton.dataset.bound = 'true';
            menuButton.dataset.noBusy = 'true';
            menuButton.addEventListener('click', (event) => {
                event.preventDefault();
                const isOpen = document.body.classList.toggle('sidebar-open');
                setMenuExpanded(isOpen);
            });
        });

        document.querySelectorAll('.ref-top-links a').forEach(link => {
            if (link.dataset.hrTopNavBound === 'true') return;
            link.dataset.hrTopNavBound = 'true';
            link.addEventListener('click', () => {
                document.body.classList.remove('sidebar-open');
                setMenuExpanded(false);
                try { sessionStorage.setItem('hrhub:page-loading', '1'); } catch {}
                window.uiPageSpinner?.show('Loading records...');
            });
        });

        const notificationButton = document.getElementById('topNotificationBtn');
        if (notificationButton && notificationButton.dataset.bound !== 'true') {
            notificationButton.dataset.bound = 'true';
            notificationButton.addEventListener('click', async (event) => {
                event.preventDefault();
                await openNotificationModal();
            });
        }
    }

    function ensureNotificationModal() {
        let modal = document.getElementById('hrNotificationModal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'hrNotificationModal';
        modal.className = 'modal hr-notification-modal';
        modal.innerHTML = `
            <div class="modal-content hr-notification-modal__content">
                <div class="modal-header">
                    <h2>Notifications</h2>
                    <button type="button" class="close-modal" data-hr-notification-close aria-label="Close">&times;</button>
                </div>
                <div class="modal-body">
                    <div id="hrNotificationBody" class="hr-notification-list">
                        <div class="loading-message">Loading notifications...</div>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        modal.addEventListener('click', (event) => {
            if (event.target.closest('[data-hr-notification-close]')) {
                modal.style.display = 'none';
            }
            if (event.target === modal) event.stopPropagation();
        });

        return modal;
    }

    function notificationRow({ title, detail, href, tone = 'info' }) {
        return `
            <a class="hr-notification-item ${tone}" href="${href}">
                <span class="hr-notification-item__dot"></span>
                <span>
                    <strong>${title}</strong>
                    <small>${detail}</small>
                </span>
            </a>
        `;
    }

    function ensureMobileInputZoomGuard() {
        if (document.getElementById('hrMobileInputZoomGuard')) return;
        const style = document.createElement('style');
        style.id = 'hrMobileInputZoomGuard';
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

    function ensureFixedTopbarScrollShell() {
        // The redesigned dashboard owns its responsive top bar and page scrolling.
        if (document.body.classList.contains('hr-redesign')) return;
        document.documentElement.classList.add('hr-dashboard-reference-root');
        if (document.getElementById('hrFixedTopbarScrollShell')) return;
        const style = document.createElement('style');
        style.id = 'hrFixedTopbarScrollShell';
        style.textContent = `
            html.hr-dashboard-reference-root,
            html.hr-dashboard-reference-root body.hr-dashboard-reference {
                height: 100vh !important;
                min-height: 100vh !important;
                overflow: hidden !important;
            }

            body.hr-dashboard-reference {
                --hr-fixed-topbar-height: 60px;
            }

            body.hr-dashboard-reference .dashboard-container.modern,
            body.hr-dashboard-reference .dashboard-container.modern .main-content,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard,
            body.hr-dashboard-reference .hr-staff-layout-dashboard {
                height: 100vh !important;
                min-height: 0 !important;
                overflow: hidden !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard {
                padding-top: var(--hr-fixed-topbar-height) !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-top-nav,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-top-nav {
                position: fixed !important;
                top: 0 !important;
                left: 50% !important;
                width: min(100%, 1080px) !important;
                max-width: 100vw !important;
                transform: translateX(-50%) !important;
                z-index: 5200 !important;
                grid-template-columns: 150px minmax(0, 1fr) auto !important;
                height: var(--hr-fixed-topbar-height) !important;
                gap: 12px !important;
                padding: 0 18px !important;
                overflow: hidden !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .menu-button-ref,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .menu-button-ref {
                display: none !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-top-brand,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-top-brand {
                min-width: 0 !important;
                white-space: nowrap !important;
                display: inline-flex !important;
                align-items: center !important;
                gap: 8px !important;
                text-decoration: none !important;
                color: #14532d !important;
                overflow: hidden !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-brand-mark,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-brand-mark {
                width: 34px !important;
                height: 34px !important;
                border-radius: 10px !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                background: #16a34a !important;
                color: #ffffff !important;
                font-size: 13px !important;
                font-weight: 900 !important;
                flex: 0 0 auto !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-brand-text,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-brand-text {
                display: inline-flex !important;
                align-items: baseline !important;
                gap: 2px !important;
                min-width: 0 !important;
                color: #14532d !important;
                font-size: 18px !important;
                font-weight: 900 !important;
                line-height: 1 !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-brand-text span,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-brand-text span {
                color: #149e5d !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-top-links,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-top-links {
                min-width: 0 !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                gap: 10px !important;
                flex-wrap: nowrap !important;
                overflow-x: auto !important;
                overflow-y: hidden !important;
                scrollbar-width: none !important;
                -ms-overflow-style: none !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-top-links::-webkit-scrollbar,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-top-links::-webkit-scrollbar {
                width: 0 !important;
                height: 0 !important;
                display: none !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-top-links a,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-top-links a {
                flex: 0 0 auto !important;
                min-width: 0 !important;
                justify-content: center !important;
                text-align: center !important;
                white-space: nowrap !important;
                font-size: 10px !important;
                line-height: 1 !important;
                padding: 0 2px 11px !important;
                border-radius: 0 !important;
                border-bottom: 2px solid transparent !important;
                color: #16a34a !important;
                text-decoration: none !important;
                font-weight: 800 !important;
                background: transparent !important;
                transition: color 180ms ease, border-color 180ms ease, transform 180ms ease !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-top-links a.active,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-top-links a.active {
                background: transparent !important;
                color: #000000 !important;
                border-bottom: 2px solid #9aae72 !important;
                transform: none !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-top-links a:not(.active):hover,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-top-links a:not(.active):hover,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-top-links a:not(.active):focus-visible {
                background: transparent !important;
                color: #16a34a !important;
                border-bottom-color: #9aae72 !important;
                transform: translateY(-1px) !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-top-icons,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-top-icons {
                display: flex !important;
                align-items: center !important;
                justify-content: flex-end !important;
                gap: 7px !important;
                flex-shrink: 0 !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-icon-circle,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-icon-circle {
                width: 34px !important;
                height: 34px !important;
                border-radius: 50% !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                text-decoration: none !important;
                font-size: 15px !important;
                font-weight: 900 !important;
                line-height: 1 !important;
                position: relative !important;
                overflow: visible !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-icon-circle.blue,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-icon-circle.blue {
                background: #eaf1ff !important;
                color: #16a34a !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-icon-circle.green,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-icon-circle.green {
                background: #e8f8ef !important;
                color: #149e5d !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-icon-circle.yellow,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-icon-circle.yellow {
                background: #fff7d6 !important;
                color: #9a6b00 !important;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-dashboard-wrap,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-dashboard-wrap,
            body.hr-dashboard-reference .hr-staff-layout-dashboard > .settings-wrap {
                height: calc(100vh - var(--hr-fixed-topbar-height)) !important;
                min-height: 0 !important;
                overflow-x: hidden !important;
                overflow-y: auto !important;
                scrollbar-width: none !important;
                -ms-overflow-style: none !important;
                -webkit-overflow-scrolling: touch;
            }

            body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-dashboard-wrap::-webkit-scrollbar,
            body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-dashboard-wrap::-webkit-scrollbar,
            body.hr-dashboard-reference .hr-staff-layout-dashboard > .settings-wrap::-webkit-scrollbar {
                width: 0 !important;
                height: 0 !important;
                display: none !important;
            }

            @media (max-width: 900px) {
                body.hr-dashboard-reference {
                    --hr-fixed-topbar-height: 58px;
                }

                body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-top-nav,
                body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-top-nav {
                    left: 0 !important;
                    width: 100% !important;
                    transform: none !important;
                    grid-template-columns: 44px minmax(0, 1fr) auto !important;
                    gap: 8px !important;
                    padding-left: 10px !important;
                    padding-right: 10px !important;
                }

                body.hr-dashboard-reference .hr-staff-layout-dashboard .menu-button-ref,
                body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .menu-button-ref {
                    display: inline-flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    width: 38px !important;
                    height: 38px !important;
                    border: 0 !important;
                    border-radius: 10px !important;
                    background: #149e5d !important;
                    color: #ffffff !important;
                    font-size: 20px !important;
                    font-weight: 900 !important;
                }

                body.hr-dashboard-reference .hr-staff-layout-dashboard .ref-top-links,
                body.hr-dashboard-reference .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-top-links {
                    display: none !important;
                }

                body.hr-dashboard-reference.sidebar-open .hr-staff-layout-dashboard .ref-top-links,
                body.hr-dashboard-reference.sidebar-open .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-top-links {
                    display: grid !important;
                    grid-column: 1 / -1 !important;
                    grid-template-columns: 1fr !important;
                    gap: 7px !important;
                    max-height: 440px !important;
                    padding: 10px 0 4px !important;
                    border-top: 1px solid #e5edf9 !important;
                    overflow: hidden !important;
                }

                body.hr-dashboard-reference.sidebar-open .hr-staff-layout-dashboard .ref-top-links a,
                body.hr-dashboard-reference.sidebar-open .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-top-links a {
                    min-height: 38px !important;
                    justify-content: flex-start !important;
                    padding: 9px 12px !important;
                    border: 0 !important;
                    border-radius: 9px !important;
                    background: #f4f8ff !important;
                    color: #16a34a !important;
                    font-size: 12px !important;
                }

                body.hr-dashboard-reference.sidebar-open .hr-staff-layout-dashboard .ref-top-links a.active,
                body.hr-dashboard-reference.sidebar-open .dashboard-container.modern .main-content .hr-staff-layout-dashboard .ref-top-links a.active {
                    background: transparent !important;
                    color: #16a34a !important;
                    border-bottom: 2px solid #9aae72 !important;
                }
            }

            @media (max-width: 560px) {
                body.hr-dashboard-reference {
                    --hr-fixed-topbar-height: 54px;
                }
            }

            /* The dashboard top bar is the shared HR top bar on every page. */
            body.hr-dashboard-reference.hr-redesign {
                --hr-fixed-topbar-height: 78px;
            }
            body.hr-dashboard-reference.hr-redesign .hr-staff-layout-dashboard .ref-top-nav {
                position: fixed !important;
                top: 0 !important;
                width: min(1320px, calc(100vw - 64px)) !important;
                max-width: none !important;
                transform: translateX(-50%) !important;
                left: 50% !important;
                display: flex !important;
                align-items: center !important;
                gap: 25px !important;
                height: 78px !important;
                min-height: 78px !important;
                padding: 15px max(28px, calc((100vw - 1380px) / 2)) !important;
                background: #fafcf6ed !important;
                border-bottom: 1px solid #dde5d4 !important;
                box-shadow: 0 2px 12px #29432a03 !important;
            }
            body.hr-dashboard-reference.hr-redesign .hr-staff-layout-dashboard .ref-top-brand {
                color: #274a34 !important;
            }
            body.hr-dashboard-reference.hr-redesign .hr-staff-layout-dashboard .ref-brand-mark {
                width: 38px !important;
                height: 38px !important;
                border-radius: 11px !important;
                background: #244e37 !important;
                color: #e5edca !important;
            }
            body.hr-dashboard-reference.hr-redesign .hr-staff-layout-dashboard .ref-top-links {
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                gap: 8px !important;
                height: auto !important;
                flex: 1 !important;
                overflow-x: auto !important;
            }
            body.hr-dashboard-reference.hr-redesign .hr-staff-layout-dashboard .ref-top-links a {
                border: 0 !important;
                border-bottom: 2px solid transparent !important;
                border-radius: 0 !important;
                padding: 10px !important;
                color: #76836b !important;
                font-size: 13px !important;
                font-weight: 700 !important;
                text-transform: uppercase !important;
                background: transparent !important;
                white-space: nowrap !important;
            }
            body.hr-dashboard-reference.hr-redesign .hr-staff-layout-dashboard .ref-top-links a.active {
                color: #365a3d !important;
                border-bottom: 2px solid #9aae72 !important;
                box-shadow: none !important;
                font-weight: 800 !important;
            }
            body.hr-dashboard-reference.hr-redesign .hr-staff-layout-dashboard .ref-top-icons {
                gap: 7px !important;
            }
            body.hr-dashboard-reference.hr-redesign .hr-staff-layout-dashboard .ref-icon-circle {
                width: 31px !important;
                height: 31px !important;
                border-radius: 9px !important;
                background: #f1f5e9 !important;
                color: #6a8056 !important;
                font-size: 13px !important;
            }
            body.hr-dashboard-reference.hr-redesign .hr-staff-layout-dashboard .ref-dashboard-wrap {
                width: min(1320px, calc(100% - 64px)) !important;
                max-width: none !important;
                margin: 0 auto !important;
            }
            @media (max-width: 640px) {
                body.hr-dashboard-reference.hr-redesign {
                    --hr-fixed-topbar-height: 65px;
                }
                body.hr-dashboard-reference.hr-redesign .hr-staff-layout-dashboard .ref-top-nav {
                    height: 65px !important;
                    min-height: 65px !important;
                    width: calc(100vw - 32px) !important;
                    left: 50% !important;
                    transform: translateX(-50%) !important;
                    padding: 14px 18px !important;
                    gap: 12px !important;
                }
                body.hr-dashboard-reference.hr-redesign .hr-staff-layout-dashboard .ref-dashboard-wrap {
                    width: calc(100% - 32px) !important;
                }
            }
        `;
        document.head.appendChild(style);
    }

    async function openNotificationModal() {
        const modal = ensureNotificationModal();
        const body = modal.querySelector('#hrNotificationBody');
        modal.style.display = 'block';
        body.innerHTML = '<div class="loading-message">Loading notifications...</div>';

        try {
            const client = (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
            if (!client) throw new Error('Supabase is not ready yet.');

            const { data: { session } } = await client.auth.getSession();
            const email = session?.user?.email;
            if (!email) throw new Error('You need to sign in again.');

            const { data: hrUser } = await client
                .from('staff')
                .select('organization_id')
                .eq('email', email)
                .maybeSingle();
            const orgId = hrUser?.organization_id;
            if (!orgId) throw new Error('Your HR profile is missing organization details.');

            const [{ data: leaveRows }, { data: appraisalRows }, { data: kpiRows }, { data: depositRows }] = await Promise.all([
                client
                    .from('leave_requests')
                    .select('id, status')
                    .eq('organization_id', orgId),
                client
                    .from('appraisals')
                    .select('id, status')
                    .eq('organization_id', orgId),
                client
                    .from('staff_kpi_progress')
                    .select('id, status')
                    .eq('organization_id', orgId),
                client
                    .from('deposit_transactions')
                    .select('id, status')
                    .eq('organization_id', orgId)
            ]);

            const leaveCount = (leaveRows || []).filter(row => row.status === 'pending_hr').length;
            const appraisalCount = (appraisalRows || []).filter(row => row.status === 'supervisor_completed').length;
            const kpiCount = (kpiRows || []).filter(row => row.status === 'pending_hr').length;
            const depositCount = (depositRows || []).filter(row => row.status === 'pending_hr').length;
            const rows = [];

            if (depositCount > 0) {
                rows.push(notificationRow({
                    title: `${depositCount} pending deposit ${depositCount === 1 ? 'transaction' : 'transactions'}`,
                    detail: 'Verify deposit and withdrawal records submitted by staff.',
                    href: 'hr-deposits.html#reviews',
                    tone: 'kpi'
                }));
            }
            if (leaveCount > 0) {
                rows.push(notificationRow({
                    title: `${leaveCount} pending leave ${leaveCount === 1 ? 'request' : 'requests'}`,
                    detail: 'Review leave requests awaiting HR action.',
                    href: 'hr-leave.html#approvals',
                    tone: 'leave'
                }));
            }
            if (appraisalCount > 0) {
                rows.push(notificationRow({
                    title: `${appraisalCount} pending ${appraisalCount === 1 ? 'appraisal' : 'appraisals'}`,
                    detail: 'Finalize appraisals completed by supervisors.',
                    href: 'hr-approvals.html',
                    tone: 'appraisal'
                }));
            }
            if (kpiCount > 0) {
                rows.push(notificationRow({
                    title: `${kpiCount} KPI ${kpiCount === 1 ? 'update' : 'updates'} awaiting HR`,
                    detail: 'Review KPI progress sent by supervisors.',
                    href: 'hr-kpi.html#reviews',
                    tone: 'kpi'
                }));
            }

            body.innerHTML = rows.length ? rows.join('') : '<div class="loading-message">No notifications yet.</div>';
        } catch (error) {
            body.innerHTML = `<div class="loading-message">${error?.message || 'Unable to load notifications.'}</div>`;
        }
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
                    <p id="hrSharedMission">Add the bank's mission statement in Settings.</p>
                </div>
            </section>
            <section class="hr-purpose-statement hr-purpose-statement--vision">
                <span class="hr-purpose-statement__marker" aria-hidden="true">V</span>
                <div>
                    <h3>Vision</h3>
                    <p id="hrSharedVision">Add the bank's vision statement in Settings.</p>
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
            mission: "Add the bank's mission statement in Settings.",
            vision: "Add the bank's vision statement in Settings."
        };
        const setPurposeText = (missionText, visionText) => {
            missionTargets.forEach((el) => { el.textContent = String(missionText || defaults.mission); });
            visionTargets.forEach((el) => { el.textContent = String(visionText || defaults.vision); });
        };

        let email = window.userEmail || '';
        try {
            const client = (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
            if (client) {
                const { data: { session } } = await client.auth.getSession();
                email = session?.user?.email || email;
            }
        } catch (error) {
            console.warn('Mission and vision session warning:', error);
        }

        try {
            let organizationId = '';
            const client = (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
            if (client && email) {
                const { data: staffRecord } = await client
                    .from('staff')
                    .select('organization_id')
                    .eq('email', email)
                    .maybeSingle();
                organizationId = staffRecord?.organization_id || '';
            }

            const organizationKey = organizationId ? `hrhub:mission-vision:org:${organizationId}` : '';
            const emailKey = `hrhub:mission-vision:${email || 'default'}`;
            const organizationValue = organizationKey ? localStorage.getItem(organizationKey) : '';
            const legacyValue = localStorage.getItem(emailKey);
            const saved = JSON.parse(organizationValue || legacyValue || 'null');
            if (organizationKey && !organizationValue && legacyValue) {
                localStorage.setItem(organizationKey, legacyValue);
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
            if (organizationKey && databasePurpose) {
                try { localStorage.setItem(organizationKey, JSON.stringify(databasePurpose)); } catch {}
            }
            setPurposeText(finalPurpose.mission, finalPurpose.vision);
        } catch (error) {
            setPurposeText(defaults.mission, defaults.vision);
            console.warn('Mission and vision display warning:', error);
        }
    }

    function bindRecordLoadingButtons() {
        document.querySelectorAll('button[onclick]').forEach(button => {
            if (button.dataset.recordLoaderBound === 'true') return;
            const match = String(button.getAttribute('onclick') || '').trim().match(/^(load[A-Za-z0-9_$]+)\(\);?$/);
            if (!match || typeof window[match[1]] !== 'function') return;

            const loader = window[match[1]];
            button.dataset.recordLoaderBound = 'true';
            button.removeAttribute('onclick');
            button.onclick = null;
            button.addEventListener('click', async () => {
                window.uiPageSpinner?.show('Refreshing records...');
                try {
                    await loader();
                } finally {
                    window.uiPageSpinner?.hide();
                }
            });
        });
    }

    window.__refreshHRPurpose = loadMissionVisionPanel;

    function render() {
        const active = getActivePage();

        // Normal sidebar layout (rail disabled)
        const container = document.querySelector('.dashboard-container');
        if (container) {
            container.classList.add('modern');
            container.classList.remove('rail-nav');
        }
        document.body.classList.add('hr-ref-sidebar-shell');
        ensureFixedTopbarScrollShell();
        ensureMissionVisionPanel();
        loadMissionVisionPanel();

        const sidebar = document.querySelector('nav.sidebar');
        if (sidebar) {
            sidebar.innerHTML = `
            <div class="ref-brand"><span class="hr-brand-identity"><span class="hr-brand-monogram" aria-hidden="true">HR</span><span class="hr-brand-label">CMBank HRIS</span></span><span class="sr-only">HR Administration</span>
            </div>

            <ul class="ref-side-nav nav-menu">
                ${navItem('hr-dashboard.html', '&#128202;', 'Dashboard', active)}
                ${navItem('hr-staff.html', '&#128101;', 'Staff Management', active)}
                ${navItem('hr-roles.html', '&#9881;&#65039;', 'Roles & Parameters', active)}
                ${navItem('hr-appraisal.html', '&#128221;', 'Appraisal Management', active, 'badgeAppraisal')}
                ${navItem('hr-approvals.html', '&#9989;', 'Approvals', active, 'badgeHrApprovals')}
                ${navItem('hr-kpi.html', '&#128200;', 'KPI Manager', active, 'badgeKpi')}
                ${navItem('hr-deposits.html', '&#128176;', 'Deposits Manager', active)}
                ${navItem('hr-leave.html', '&#127958;&#65039;', 'Leave Management', active, 'badgeLeave')}
                ${navItem('hr-payroll.html', '&#128176;', 'Payroll', active)}
                ${navItem('../staff/staff-dashboard.html', '&#8644;', 'Staff View', active)}
            </ul>

            <div class="ref-help-card sidebar-footer">
                <div class="ref-help-illustration">&#128187;</div>
                <h3>Need Help?</h3>
                <p>Talk to support or sign out from your HR workspace here.</p>
                <div class="user-info user-info-ref" id="userInfo">Loading...</div>
                <div class="ref-help-actions">
                    <button type="button" class="ref-help-btn" data-chat-open="true">
                        <span>Support</span>
                        <span class="nav-badge" data-chat-badge style="display:none;">0</span>
                    </button>
                    <button type="button" class="ref-help-btn ref-help-btn--ghost" id="logout">Logout</button>
                </div>
            </div>
            `;
            loadSidebarUserInfo();
            ensureMobileToggle(sidebar);
        }

        loadPendingBadges();
        setTimeout(loadPendingBadges, 1200);
        startHrBadgePolling();
        bindLogout();
        bindSharedTopNav();
        bindRecordLoadingButtons();
        bindSupportButton();
        ensureResponsiveTables();
        ensureMobileInputZoomGuard();
        loadOrganizationTheme();
        ensureChat();
        ensureAIAssistant();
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
            const infoEl = document.getElementById('userInfo');
            if (!infoEl) return;
            const client = (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
            if (!client) return;
            await ensureNotificationsScript();

            const { data: { session } } = await client.auth.getSession();
            const email = session?.user?.email;
            if (!email) return;

            const profile = window.getCurrentHRProfile
                ? await window.getCurrentHRProfile(client)
                : null;

            if (!profile) return;
            let orgName = profile?.organizations?.name || '';
            if (!orgName && profile?.organization_id) {
                const { data: org } = await client
                    .from('organizations')
                    .select('name')
                    .eq('id', profile.organization_id)
                    .maybeSingle();
                orgName = org?.name || '';
            }
            if (!orgName) {
                try {
                    orgName = localStorage.getItem('org_name') || '';
                } catch {}
            }
            supportState.email = email;
            supportState.organizationId = profile.organization_id || null;
            supportState.organizationName = orgName || '';
            supportState.userName = profile?.name || '';
            infoEl.innerHTML = `
                <p><strong>${profile.name || 'HR User'}</strong></p>
                <p>HR Administrator</p>
                <p>${orgName || 'Organization'}</p>
            `;
            try {
                await window.HRNotify?.bootstrap({
                    supabaseClient: client,
                    email,
                    organizationId: profile.organization_id
                });
            } catch (err) {
                console.warn('HR notification bootstrap warning:', err);
            }
        } catch (e) {
            console.warn('Sidebar user info warning:', e);
        }
    }

    async function getSupportContext() {
        const client = (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
        if (!client) throw new Error('Supabase client is not available.');

        if (supportState.email && supportState.organizationId) {
            return { client, ...supportState };
        }

        const { data: { session } } = await client.auth.getSession();
        const email = session?.user?.email || '';
        if (!email) throw new Error('You need to be logged in to contact support.');

        const profile = window.getCurrentHRProfile
            ? await window.getCurrentHRProfile(client)
            : null;

        if (!profile?.organization_id) {
            throw new Error('Your HR profile is missing organization details.');
        }

        supportState.email = email;
        supportState.organizationId = profile.organization_id;
        supportState.organizationName = profile?.organizations?.name || '';
        supportState.userName = profile?.name || '';

        return { client, ...supportState };
    }

    function escapeSupportHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    }

    function formatSupportDate(value) {
        const date = value ? new Date(value) : null;
        return date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : '';
    }

    async function loadSupportHistory(ctx) {
        const list = ensureSupportFallbackModal().querySelector('#supportHistoryList');
        list.textContent = 'Loading...';
        try {
            const { data, error } = await ctx.client
                .from('support_requests')
                .select('*')
                .eq('sender_email', ctx.email);
            if (error) throw error;
            const rows = (data || []).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
            if (!rows.length) {
                list.textContent = 'You have not sent any support requests yet.';
                return;
            }
            supportState.history = rows;
            list.innerHTML = rows.map((row, index) => {
                const resolved = row.status === 'resolved';
                const resolvedText = resolved && row.resolved_at ? ` • Resolved ${formatSupportDate(row.resolved_at)}` : '';
                return `<div class="support-history__item" data-support-index="${index}" role="button" tabindex="0">
                    <div class="support-history__top">
                        <strong>${escapeSupportHtml(row.subject || 'No subject')}</strong>
                        <span class="support-status support-status--${resolved ? 'resolved' : 'open'}">${resolved ? 'Resolved' : 'Open'}</span>
                    </div>
                    <p>${escapeSupportHtml(row.message || '')}</p>
                    <small>Sent ${escapeSupportHtml(formatSupportDate(row.created_at))}${escapeSupportHtml(resolvedText)}</small>
                </div>`;
            }).join('');
        } catch (error) {
            console.warn('Support history warning:', error);
            list.textContent = 'Unable to load your requests.';
        }
    }

    function ensureSupportFallbackModal() {
        if (supportState.modal) return supportState.modal;
        const wrap = document.createElement('div');
        wrap.className = 'modal support-fallback-modal';
        wrap.id = 'supportFallbackModal';
        wrap.innerHTML = `
            <div class="modal-content support-fallback-modal__content">
                <div class="modal-header">
                    <h2>Support Request</h2>
                    <button type="button" class="close" data-support-close data-no-busy="true" aria-label="Close">&times;</button>
                </div>
                <div class="modal-body">
                    <div id="supportListView">
                        <div class="support-list-head">
                            <p class="support-fallback-modal__intro">Your requests go straight to the Super Admin dashboard. Click a request to view the conversation.</p>
                            <button type="button" class="btn btn-primary" id="supportNewRequestBtn" data-no-busy="true">New request</button>
                        </div>
                        <div class="support-history">
                            <h3>My requests</h3>
                            <div id="supportHistoryList"></div>
                        </div>
                    </div>
                    <form id="supportFallbackForm" style="display:none">
                        <div class="form-group">
                            <label for="supportFallbackSubject">Subject</label>
                            <input type="text" id="supportFallbackSubject" maxlength="120" placeholder="Brief subject">
                        </div>
                        <div class="form-group">
                            <label for="supportFallbackMessage">Message</label>
                            <textarea id="supportFallbackMessage" rows="5" placeholder="Describe the issue or help you need" required></textarea>
                        </div>
                        <div class="support-fallback-modal__meta" id="supportFallbackMeta"></div>
                        <div class="modal-actions support-fallback-modal__actions">
                            <button type="button" class="btn btn-secondary" id="supportBackBtn" data-no-busy="true">Back</button>
                            <button type="submit" class="btn btn-primary" id="supportFallbackSubmit" data-no-busy="true">Send Request</button>
                        </div>
                    </form>
                </div>
            </div>
        `;
        document.body.appendChild(wrap);

        const formModal = document.createElement('div');
        formModal.className = 'modal support-fallback-modal';
        formModal.id = 'supportNewRequestModal';
        formModal.innerHTML = `
            <div class="modal-content support-fallback-modal__content">
                <div class="modal-header">
                    <h2>New Support Request</h2>
                    <button type="button" class="close" data-support-form-close data-no-busy="true" aria-label="Close">&times;</button>
                </div>
                <div class="modal-body"></div>
            </div>`;
        document.body.appendChild(formModal);
        const form = wrap.querySelector('#supportFallbackForm');
        form.style.display = '';
        formModal.querySelector('.modal-body').appendChild(form);
        formModal.querySelector('[data-support-form-close]').addEventListener('click', () => showSupportView('list'));

        wrap.querySelectorAll('[data-support-close]').forEach((el) => {
            el.addEventListener('click', closeSupportFallbackModal);
        });
        wrap.addEventListener('click', (event) => {
            if (event.target === wrap) event.stopPropagation();
        });
        form.addEventListener('submit', submitSupportFallbackRequest);
        wrap.querySelector('#supportNewRequestBtn')?.addEventListener('click', () => showSupportView('form'));
        form.querySelector('#supportBackBtn')?.addEventListener('click', () => showSupportView('list'));
        wrap.querySelector('#supportHistoryList')?.addEventListener('click', (event) => {
            const item = event.target.closest('[data-support-index]');
            if (!item) return;
            openSupportDetail(supportState.history?.[Number(item.dataset.supportIndex)]);
        });
        supportState.modal = wrap;
        return wrap;
    }

    function openSupportDetail(row) {
        if (!row) return;
        markSupportSeen(row);
        let detail = document.getElementById('supportDetailModal');
        if (!detail) {
            detail = document.createElement('div');
            detail.className = 'modal support-fallback-modal';
            detail.id = 'supportDetailModal';
            detail.innerHTML = `
                <div class="modal-content support-fallback-modal__content">
                    <div class="modal-header">
                        <h2 id="supportDetailTitle"></h2>
                        <button type="button" class="close" data-support-detail-close data-no-busy="true" aria-label="Close">&times;</button>
                    </div>
                    <div class="modal-body">
                        <div class="support-chat" id="supportDetailChat"></div>
                        <div class="modal-actions">
                            <button type="button" class="btn btn-secondary" data-support-detail-close data-no-busy="true">Close</button>
                        </div>
                    </div>
                </div>`;
            document.body.appendChild(detail);
            detail.querySelectorAll('[data-support-detail-close]').forEach((el) => {
                el.addEventListener('click', () => { detail.style.display = 'none'; });
            });
        }
        const resolved = row.status === 'resolved';
        detail.querySelector('#supportDetailTitle').textContent = row.subject || 'No subject';
        detail.querySelector('#supportDetailChat').innerHTML = `
                <div class="support-chat__item support-chat__item--mine">
                    <div class="support-chat__name">${escapeSupportHtml(row.sender_name || 'You')}</div>
                    <div class="support-chat__bubble">
                        <div class="support-chat__text">${escapeSupportHtml(row.message || '')}</div>
                        <div class="support-chat__time">${escapeSupportHtml(formatSupportDate(row.created_at))}</div>
                    </div>
                </div>
                ${(row.replies || []).map(reply => `
                <div class="support-chat__item support-chat__item--theirs">
                    <div class="support-chat__name">${escapeSupportHtml(reply.sender_name || 'Super Admin')}</div>
                    <div class="support-chat__bubble">
                        <div class="support-chat__text">${escapeSupportHtml(reply.message || '')}</div>
                        <div class="support-chat__time">${escapeSupportHtml(formatSupportDate(reply.created_at))}</div>
                    </div>
                </div>`).join('')}
                <div class="support-chat__status support-chat__status--${resolved ? 'resolved' : 'open'}">
                    ${resolved
                        ? `Resolved${row.resolved_at ? ` ${escapeSupportHtml(formatSupportDate(row.resolved_at))}` : ''}`
                        : 'Open · waiting for admin response'}
                </div>`;
        detail.style.display = 'block';
    }

    function showSupportView(view) {
        const formModal = document.getElementById('supportNewRequestModal');
        if (!formModal) return;
        const isForm = view === 'form';
        formModal.style.display = isForm ? 'block' : 'none';
        if (isForm) {
            setTimeout(() => {
                try { formModal.querySelector('#supportFallbackSubject')?.focus(); } catch {}
            }, 0);
        }
    }

    async function openSupportFallbackModal() {
        const modal = ensureSupportFallbackModal();
        const meta = document.getElementById('supportFallbackMeta');
        let ctx;
        try {
            ctx = await getSupportContext();
            meta.textContent = `From: ${ctx.userName || ctx.email}${ctx.organizationName ? ` • ${ctx.organizationName}` : ''}`;
        } catch (error) {
            meta.textContent = '';
            alert(error?.message || 'Unable to load your support details.');
            return;
        }
        showSupportView('list');
        modal.style.display = 'block';
        loadSupportHistory(ctx);
    }

    function closeSupportFallbackModal() {
        const modal = ensureSupportFallbackModal();
        modal.style.display = 'none';
    }

    async function submitSupportFallbackRequest(event) {
        event.preventDefault();
        const modal = ensureSupportFallbackModal();
        const submitBtn = document.getElementById('supportFallbackSubmit');
        const subjectEl = document.getElementById('supportFallbackSubject');
        const messageEl = document.getElementById('supportFallbackMessage');
        const subject = String(subjectEl?.value || '').trim();
        const message = String(messageEl?.value || '').trim();

        if (!message) {
            alert('Please enter your support message.');
            messageEl?.focus();
            return;
        }

        try {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Sending...';
            const ctx = await getSupportContext();

            const { error } = await ctx.client
                .from('support_requests')
                .insert([{
                    organization_id: ctx.organizationId,
                    organization_name: ctx.organizationName,
                    sender_email: ctx.email,
                    sender_name: ctx.userName,
                    subject,
                    message,
                    status: 'open',
                    created_at: new Date().toISOString(),
                    resolved_at: null
                }]);
            if (error) throw error;

            subjectEl.value = '';
            messageEl.value = '';
            alert('Support request sent successfully.');
            showSupportView('list');
            loadSupportHistory(ctx);
        } catch (error) {
            console.warn('Support fallback warning:', error);
            const msg = String(error?.message || '');
            if (msg.toLowerCase().includes('support_requests')) {
                alert('Support is unavailable right now. Please contact your administrator.');
                return;
            }
            alert(msg || 'Support request could not be sent right now.');
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Send Request';
        }
    }

    function applyBadge(id, count) {
        if(id === 'topNotificationBadge' && window.HRDashboardActivity?.ownsBadge) return;
        const c = Number(count || 0);
        hrBadgeCounts[id] = c;
        const targets = [
            ...document.querySelectorAll(`#${id}`),
            ...document.querySelectorAll(`[data-badge-key="${id}"]`)
        ];
        targets.forEach((el) => {
            el.textContent = String(c);
            el.style.display = c > 0 ? 'inline-flex' : 'none';
            el.classList.toggle('is-hidden', c <= 0);
        });
    }

    async function loadPendingBadges() {
        try {
            const client = (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
            if (!client) return;
            const { data: { session } } = await client.auth.getSession();
            const email = session?.user?.email;
            if (!email) return;

            const { data: hrUser } = await client
                .from('staff')
                .select('organization_id')
                .eq('email', email)
                .maybeSingle();
            const orgId = hrUser?.organization_id;
            if (!orgId) return;

            const [{ data: leavePendingRows }, { data: appraisalPendingRows }, { data: kpiPendingRows }, { data: depositPendingRows }] = await Promise.all([
                client
                    .from('leave_requests')
                    .select('id, status')
                    .eq('organization_id', orgId),
                client
                    .from('appraisals')
                    .select('id, status')
                    .eq('organization_id', orgId),
                client
                    .from('staff_kpi_progress')
                    .select('id, status')
                    .eq('organization_id', orgId),
                client
                    .from('deposit_transactions')
                    .select('id, status')
                    .eq('organization_id', orgId)
            ]);

            const leaveCount = (leavePendingRows || []).filter(row => row.status === 'pending_hr').length;
            const appraisalCount = (appraisalPendingRows || []).filter(row => row.status === 'supervisor_completed').length;
            const kpiCount = (kpiPendingRows || []).filter(row => row.status === 'pending_hr').length;
            const depositCount = (depositPendingRows || []).filter(row => row.status === 'pending_hr').length;
            const approvalCount = leaveCount + appraisalCount + kpiCount + depositCount;
            applyBadge('badgeLeave', leaveCount);
            applyBadge('badgeAppraisal', appraisalCount);
            applyBadge('badgeKpi', kpiCount);
            applyBadge('badgeHrApprovals', approvalCount);
            applyBadge('topNotificationBadge', approvalCount);
            setupHrBadgeRealtime(client, orgId);
        } catch (e) {
            console.warn('Sidebar badge warning:', e);
        }
    }
    window.loadHrPendingBadges = async function () {
        await loadPendingBadges();
        try { hrBadgeBroadcast?.postMessage('refresh'); } catch (_) { /* other tabs refresh on their own timer */ }
    };

    const hrBadgeBroadcast = (() => {
        try {
            const channel = new BroadcastChannel('hr-dashboard-badges');
            channel.onmessage = () => scheduleHrBadgeRefresh();
            return channel;
        } catch (_) {
            return null;
        }
    })();

    function scheduleHrBadgeRefresh() {
        clearTimeout(hrBadgeRefreshTimer);
        hrBadgeRefreshTimer = setTimeout(loadPendingBadges, 350);
    }

    function startHrBadgePolling() {
        if (window.__hrBadgePollingStarted) return;
        window.__hrBadgePollingStarted = true;
        setInterval(() => { if (!document.hidden) loadPendingBadges(); }, 10000);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleHrBadgeRefresh(); });
        window.addEventListener('focus', scheduleHrBadgeRefresh);
        window.addEventListener('online', scheduleHrBadgeRefresh);
    }

    function setupHrBadgeRealtime(client, orgId) {
        try {
            if (!client || hrBadgeRealtimeChannel) return;
            const orgFilter = orgId ? `organization_id=eq.${orgId}` : '';
            if (!orgFilter) return;
            hrBadgeRealtimeChannel = client
                .channel('hr-dashboard-counters')
                .on('postgres_changes', { event: '*', schema: 'public', table: 'leave_requests', filter: orgFilter }, scheduleHrBadgeRefresh)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'appraisals', filter: orgFilter }, scheduleHrBadgeRefresh)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'staff_kpi_progress', filter: orgFilter }, scheduleHrBadgeRefresh)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'deposit_transactions', filter: orgFilter }, scheduleHrBadgeRefresh)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'staff', filter: orgFilter }, scheduleHrBadgeRefresh)
                .subscribe(status => {
                    if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
                        try { client.removeChannel(hrBadgeRealtimeChannel); } catch (_) { /* already closed */ }
                        hrBadgeRealtimeChannel = null;
                    }
                });
        } catch (error) {
            console.warn('HR realtime badge warning:', error);
        }
    }

    function ensureChat() {
        if (window.__hrChatInit) return;
        window.__hrChatInit = true;

        const start = async () => {
            const client = (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
            if (!client || !window.ChatWidget) return;
            try {
                await window.ChatWidget.initForHr({ supabaseClient: client });
            } catch (e) {
                console.warn('Chat init warning:', e);
            }
        };

        if (window.ChatWidget) {
            start();
        } else {
            window.__hrChatInitFailed = true;
            console.warn('Chat widget is not available on this page.');
        }
    }

    function ensureAIAssistant() {
        if (window.__hrAiAssistantInit) return;
        window.__hrAiAssistantInit = true;

        const start = async () => {
            try {
                if (window.HRHubAIAssistant) {
                    await window.HRHubAIAssistant.init({ portal: 'hr' });
                }
            } catch (e) {
                console.warn('HR AI assistant init warning:', e);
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

    const SUPPORT_SEEN_KEY = 'hrSupportSeenReplies';

    function getSupportSeen() {
        try { return JSON.parse(localStorage.getItem(SUPPORT_SEEN_KEY) || '{}'); } catch { return {}; }
    }

    function markSupportSeen(row) {
        if (!row?.id) return;
        const seen = getSupportSeen();
        seen[row.id] = row.replies?.length || 0;
        localStorage.setItem(SUPPORT_SEEN_KEY, JSON.stringify(seen));
        loadSupportBadge();
    }

    function updateSupportBadge(count) {
        const button = document.getElementById('openHrSupportBtn');
        if (!button) return;
        let badge = document.getElementById('hrSupportBadge');
        if (!badge) {
            button.style.position = 'relative';
            badge = document.createElement('span');
            badge.id = 'hrSupportBadge';
            badge.setAttribute('aria-label', 'New admin responses');
            badge.style.cssText = 'position:absolute;top:-6px;right:-6px;min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:#dc2626;color:#fff;font-size:11px;font-weight:700;line-height:20px;text-align:center;box-shadow:0 0 0 2px #fff';
            button.appendChild(badge);
        }
        badge.textContent = String(count);
        badge.style.display = count > 0 ? 'block' : 'none';
    }

    async function loadSupportBadge() {
        if (!document.getElementById('openHrSupportBtn')) return;
        try {
            const ctx = await getSupportContext();
            const { data, error } = await ctx.client
                .from('support_requests')
                .select('*')
                .eq('sender_email', ctx.email);
            if (error) throw error;
            const seen = getSupportSeen();
            const count = (data || []).filter(row => (row.replies?.length || 0) > (seen[row.id] || 0)).length;
            updateSupportBadge(count);
        } catch (error) {
            console.warn('Support badge warning:', error);
        }
    }

    function bindSupportButton() {
        window.openHrSupportRequest = () => openSupportFallbackModal();
        loadSupportBadge();
        if (!window.__hrSupportBadgeTimer) window.__hrSupportBadgeTimer = setInterval(loadSupportBadge, 60000);
        const button = document.querySelector('[data-chat-open="true"]');
        if (!button || button.dataset.bound === 'true') return;
        button.dataset.bound = 'true';
        button.addEventListener('click', async (e) => {
            e.preventDefault();
            try {
                if (!window.__openSupportChat) {
                    ensureChat();
                    if (window.__hrChatInitFailed) {
                        await openSupportFallbackModal();
                        return;
                    }
                    setTimeout(() => {
                        try {
                            if (window.__openSupportChat) {
                                window.__openSupportChat();
                            } else {
                                openSupportFallbackModal();
                            }
                        } catch {}
                    }, 450);
                    return;
                }
                window.__openSupportChat();
            } catch (err) {
                console.warn('Support button warning:', err);
            }
        });
    }

    function ensureResponsiveTables() {
        const scrollParents = [
            'table-container',
            'staff-table-container',
            'roles-table-container',
            'approval-table-wrapper',
            'approval-table-wrap',
            'payroll-staff-table-wrap',
            'payroll-levels-table-wrap',
            'levels-table-container',
            'dashboard-table-wrap',
            'kpi-table-wrap',
            'appraisal-table-wrap',
            'settings-table-wrap',
            'responsive-table-scroll'
        ];

        const isWrapped = (table) => {
            const parent = table.parentElement;
            return parent && scrollParents.some(className => parent.classList.contains(className));
        };

        const wrapTables = () => {
            document.querySelectorAll('main table, .modal table').forEach((table) => {
                if (!(table instanceof HTMLElement)) return;
                if (table.closest('#hrPayslipPdf, .pdf-page, template')) return;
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
        if (window.__hrResponsiveTablesObserver) return;
        window.__hrResponsiveTablesObserver = new MutationObserver(() => {
            window.clearTimeout(window.__hrResponsiveTablesTimer);
            window.__hrResponsiveTablesTimer = window.setTimeout(wrapTables, 60);
        });
        window.__hrResponsiveTablesObserver.observe(document.body, { childList: true, subtree: true });
    }

    function ensureMobileToggle(sidebar) {
        const headerMenuButtons = Array.from(document.querySelectorAll('[data-hr-menu-toggle], .hr-staff-layout-dashboard .menu-button-ref'));
        const setMenuExpanded = (isOpen) => {
            headerMenuButtons.forEach(button => button.setAttribute('aria-expanded', String(isOpen)));
        };
        const toggleMobileNav = (event) => {
            event?.preventDefault?.();
            const isOpen = document.body.classList.toggle('sidebar-open');
            setMenuExpanded(isOpen);
        };
        const closeMobileNav = () => {
            document.body.classList.remove('sidebar-open');
            setMenuExpanded(false);
        };

        if (!document.querySelector('.sidebar-overlay')) {
            const overlay = document.createElement('div');
            overlay.className = 'sidebar-overlay';
            overlay.addEventListener('click', closeMobileNav);
            document.body.appendChild(overlay);
        }

        if (!document.querySelector('.sidebar-toggle-btn')) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'sidebar-toggle-btn';
            btn.setAttribute('aria-label', 'Menu');
            btn.dataset.noBusy = 'true';
            btn.textContent = '\u2261';
            btn.addEventListener('click', toggleMobileNav);
            document.body.appendChild(btn);
        }

        headerMenuButtons.forEach(button => {
            if (button.dataset.bound === 'true') return;
            button.dataset.bound = 'true';
            button.dataset.noBusy = 'true';
            button.addEventListener('click', toggleMobileNav);
        });

        if (!document.querySelector('.sidebar-refresh-btn')) {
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
        sidebar.querySelectorAll('a').forEach(a => {
            a.addEventListener('click', () => {
                try { closeMobileNav(); } catch {}
            });
        });

        // Auto-close when resizing to desktop.
        window.addEventListener('resize', () => {
            if (window.innerWidth > 768) closeMobileNav();
        });
    }

    function bindLogout() {
        const logout = document.getElementById('logout');
        if (!logout || logout.dataset.bound === 'true') return;
        logout.dataset.bound = 'true';
        logout.addEventListener('click', async (e) => {
            e.preventDefault();
            try {
                const client = (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
                if (client) await client.auth.signOut();
            } catch (err) {
                console.warn('HR logout warning:', err);
            } finally {
                window.location.href = '../../index.html?login=1';
            }
        });
    }

    async function loadOrganizationTheme() {
        if (!window.HRHubOrgTheme) return;
        try {
            const client = (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
            if (!client) return;
            const { data: { session } } = await client.auth.getSession();
            const email = session?.user?.email || '';
            if (!email) return;
            const profile = window.getCurrentHRProfile ? await window.getCurrentHRProfile(client) : null;
            const organizationId = profile?.organization_id || '';

            await window.HRHubOrgTheme.loadForOrganization({
                supabaseClient: client,
                organizationId,
                email
            });
        } catch (error) {
            console.warn('HR organization theme warning:', error);
        }
    }

    renderSharedTopNav();

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', render);
    } else {
        render();
    }
})();
