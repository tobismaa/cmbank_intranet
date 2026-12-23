// Organization dashboard theme helper.
(function () {
    const THEMES = {
        'default-green': {
            label: 'Default Green',
            description: 'Clean solid green accents for the default dashboard theme.',
            colors: {
                primary: '#16a34a',
                primaryDark: '#15803d',
                accent: '#22c55e',
                accentWarm: '#ffbd17',
                pageBg: '#ffffff',
                pageBg2: '#ffffff',
                panel: '#ffffff',
                text: '#14532d',
                muted: '#5f7f6b'
            }
        }
    };

    const DEFAULT_THEME = 'default-green';
    const LAST_THEME_KEY = 'hrhub:org-theme:last';

    function normalizeTheme(themeId) {
        return DEFAULT_THEME;
    }

    function orgStorageKey(organizationId) {
        return organizationId ? `hrhub:org-theme:org:${organizationId}` : '';
    }

    function emailStorageKey(email) {
        return email ? `hrhub:org-theme:${String(email).trim().toLowerCase()}` : '';
    }

    function setStorage(key, value) {
        if (!key) return;
        try { localStorage.setItem(key, value); } catch {}
    }

    function getStorage(key) {
        if (!key) return '';
        try { return localStorage.getItem(key) || ''; } catch { return ''; }
    }

    function injectStyles() {
        let style = document.getElementById('orgThemeRuntimeStyles');
        if (style) {
            document.head.appendChild(style);
            return;
        }
        style = document.createElement('style');
        style.id = 'orgThemeRuntimeStyles';
        style.textContent = `
            :root {
                --org-primary: #16a34a;
                --org-primary-dark: #15803d;
                --org-accent: #22c55e;
                --org-accent-warm: #ffbd17;
                --org-page-bg: #ffffff;
                --org-page-bg-2: #ffffff;
                --org-panel: #ffffff;
                --org-text: #14532d;
                --org-muted: #5f7f6b;
            }

            body[data-org-theme] {
                --text: var(--org-text) !important;
                --muted: var(--org-muted) !important;
                --panel: var(--org-panel) !important;
                --navy-1: var(--org-primary) !important;
                --navy-2: var(--org-primary-dark) !important;
                --blue: var(--org-primary) !important;
                --blue-soft: color-mix(in srgb, var(--org-primary) 12%, #ffffff) !important;
                --green: var(--org-accent) !important;
                --orange: var(--org-accent-warm) !important;
                --shadow: 0 18px 45px color-mix(in srgb, var(--org-primary) 14%, transparent) !important;
            }

            html,
            body[data-org-theme] {
                background: #ffffff !important;
            }

            body[data-org-theme] .sidebar {
                background: var(--org-primary-dark) !important;
            }

            body[data-org-theme] .nav-item.active,
            body[data-org-theme] .brand-logo__badge {
                background: var(--org-primary) !important;
            }

            body[data-org-theme] .brand-logo__text,
            body[data-org-theme] .brand-logo__accent {
                background-image: none !important;
                color: #ffffff !important;
            }

            body[data-org-theme] table,
            body[data-org-theme] table th,
            body[data-org-theme] table td {
                font-family: 'Inter', -apple-system, sans-serif !important;
            }

            body[data-org-theme] table > thead > tr > th,
            body[data-org-theme] table > tbody > tr > td,
            body[data-org-theme] table > tfoot > tr > td {
                color: #111827 !important;
            }

            body[data-org-theme] table,
            body[data-org-theme] table *,
            body[data-org-theme] table *::before,
            body[data-org-theme] table *::after {
                color: #111827 !important;
                font-family: 'Inter', -apple-system, sans-serif !important;
            }

            body[data-org-theme].staff-dashboard-reference,
            body[data-org-theme].staff-page-reference,
            body[data-org-theme].staff-leave-reference,
            body[data-org-theme].hr-dashboard-reference {
                background: var(--org-page-bg) !important;
                color: var(--org-text) !important;
            }

            body[data-org-theme] .staff-reference-shell,
            body[data-org-theme] .staff-main-ref,
            body[data-org-theme] .staff-ref-page,
            body[data-org-theme] .hr-staff-layout-dashboard,
            body[data-org-theme] .dashboard-container.modern .main-content {
                background: transparent !important;
            }

            body[data-org-theme] .ref-top-nav {
                background: color-mix(in srgb, var(--org-panel) 96%, var(--org-page-bg)) !important;
                border-bottom-color: color-mix(in srgb, var(--org-primary) 13%, transparent) !important;
                box-shadow: 0 10px 26px color-mix(in srgb, var(--org-primary) 13%, transparent) !important;
            }

            body[data-org-theme] .ref-brand-mark,
            body[data-org-theme] .ref-top-brand::before,
            body[data-org-theme] .menu-button-ref,
            body[data-org-theme] .ref-icon-circle.blue,
            body[data-org-theme] #topNotificationBtn.ref-icon-circle,
            body[data-org-theme] #logout.ref-icon-circle:not(.logout-button),
            body[data-org-theme] .quick-actions-row a,
            body[data-org-theme] .quick-actions-row button,
            body[data-org-theme] .quick-actions-row a.kpi-action,
            body[data-org-theme] .btn-primary,
            body[data-org-theme] .save-settings-btn,
            body[data-org-theme] .action-card,
            body[data-org-theme] .ref-card-action,
            body[data-org-theme] .leave-overview-card button,
            body[data-org-theme] .progress-blue,
            body[data-org-theme] .dashboard-mini-table .action-btn,
            body[data-org-theme] .dashboard-mini-table .tiny-btn {
                background: var(--org-primary) !important;
                border-color: var(--org-primary) !important;
                color: #ffffff !important;
            }

            body[data-org-theme] .ref-brand-text span,
            body[data-org-theme] .ref-top-brand span,
            body[data-org-theme] .ref-top-links a:hover,
            body[data-org-theme] .ref-page-title,
            body[data-org-theme] .section-header h2,
            body[data-org-theme] .card h2,
            body[data-org-theme] .stat-card h3,
            body[data-org-theme] .ref-card-action,
            body[data-org-theme] .ref-dashboard-card h3,
            body[data-org-theme] .ref-card-head h3,
            body[data-org-theme] .stat-value,
            body[data-org-theme] .leave-overview-card strong,
            body[data-org-theme] .profile-field-item .field-value,
            body[data-org-theme] .profile-tab-btn.active,
            body[data-org-theme] .mini-stat strong,
            body[data-org-theme] .task-title,
            body[data-org-theme] .hr-stat-tile strong,
            body[data-org-theme] .ref-menu-dot {
                color: var(--org-primary) !important;
            }

            body[data-org-theme] .ref-top-links a.active {
                border-bottom-color: var(--org-accent-warm) !important;
            }

            body[data-org-theme] .ref-profile-banner {
                background: radial-gradient(ellipse at 85% 15%, #73925233, transparent 55%), linear-gradient(115deg, #173f2e, #2e5439) !important;
                border-color: #2a5039 !important;
                box-shadow: 0 10px 24px #243d2a0c !important;
            }

            body[data-org-theme] .ref-hero-avatar,
            body[data-org-theme] .profile-avatar-large,
            body[data-org-theme] .ref-icon-circle.yellow,
            body[data-org-theme] .ref-edit-btn,
            body[data-org-theme] #viewProfileMobile.ref-icon-circle {
                background: var(--org-accent-warm) !important;
                color: var(--org-primary-dark) !important;
            }

            body[data-org-theme] .ref-icon-circle.green,
            body[data-org-theme] #staffNotificationMessages.ref-icon-circle,
            body[data-org-theme] [data-staff-notifications-trigger].ref-icon-circle {
                background: var(--org-accent) !important;
                color: #ffffff !important;
            }

            body[data-org-theme] .ref-dashboard-card,
            body[data-org-theme] .dashboard-card,
            body[data-org-theme] .card,
            body[data-org-theme] .stat-card,
            body[data-org-theme] .settings-card,
            body[data-org-theme] .panel-card,
            body[data-org-theme] .profile-side-card,
            body[data-org-theme] .hours-card,
            body[data-org-theme] .leave-overview-card,
            body[data-org-theme] .hr-stat-tile,
            body[data-org-theme] .chart-shell,
            body[data-org-theme] .department-chart-layout,
            body[data-org-theme] .legend-row,
            body[data-org-theme] .approval-mini-card,
            body[data-org-theme] .role-mini-card,
            body[data-org-theme] .empty-state-admin,
            body[data-org-theme] .dashboard-table-wrap,
            body[data-org-theme] .kpi-card,
            body[data-org-theme] .kpi-empty,
            body[data-org-theme] .kpi-overview-item,
            body[data-org-theme] .kpi-stat,
            body[data-org-theme] .kpi-sub-tabs,
            body[data-org-theme] .modal-content {
                background: var(--org-panel) !important;
                border-color: color-mix(in srgb, var(--org-primary) 14%, #ffffff) !important;
                box-shadow: 0 18px 44px color-mix(in srgb, var(--org-primary) 14%, transparent) !important;
            }

            body[data-org-theme] .ref-page-title::before,
            body[data-org-theme] .ref-dashboard-card::before,
            body[data-org-theme] .status.approved,
            body[data-org-theme] .status.official,
            body[data-org-theme] .dashboard-mini-table .action-btn:hover,
            body[data-org-theme] .dashboard-mini-table .tiny-btn:hover {
                background: var(--org-accent) !important;
            }

            body[data-org-theme] .quick-actions-title,
            body[data-org-theme] .ref-card-head h3,
            body[data-org-theme] .ref-dashboard-card h3,
            body[data-org-theme] .modal-header h2,
            body[data-org-theme] .profile-field-item .field-label {
                color: var(--org-text) !important;
            }

            body[data-org-theme] .empty-panel-note,
            body[data-org-theme] .muted,
            body[data-org-theme] .stat-label,
            body[data-org-theme] .profile-field-item .field-label,
            body[data-org-theme] .message-modal-item span,
            body[data-org-theme] .hr-stat-tile span,
            body[data-org-theme] .hr-stat-tile small {
                color: var(--org-muted) !important;
            }

            body[data-org-theme] .event-icon.blue,
            body[data-org-theme] .announcement-icon.blue,
            body[data-org-theme] .quick-link-icon.blue,
            body[data-org-theme] .mini-stat--attendance .mini-stat-icon {
                background: color-mix(in srgb, var(--org-primary) 12%, #ffffff) !important;
                color: var(--org-primary) !important;
            }

            body[data-org-theme] .modal-header,
            body[data-org-theme] .messages-modal-shell .modal-header,
            body[data-org-theme] #profileModal .profile-header {
                background: var(--org-primary) !important;
                color: #ffffff !important;
            }

            body[data-org-theme] .modal-header h2,
            body[data-org-theme] .messages-modal-shell .modal-header h2,
            body[data-org-theme] #profileModal .profile-header h3,
            body[data-org-theme] #profileModal .profile-header p,
            body[data-org-theme] .modal-header .close-modal {
                color: #ffffff !important;
            }

            body[data-org-theme] .kpi-header,
            body[data-org-theme] .kpi-action-row {
                background: var(--org-panel) !important;
                border-color: color-mix(in srgb, var(--org-primary) 13%, #ffffff) !important;
            }

            body[data-org-theme] .kpi-name,
            body[data-org-theme] .kpi-value-item .value,
            body[data-org-theme] .kpi-overview-value,
            body[data-org-theme] .kpi-stat .number,
            body[data-org-theme] .kpi-stat .number.blue,
            body[data-org-theme] .kpi-empty h3 {
                color: var(--org-primary) !important;
            }

            body[data-org-theme] .kpi-value-item .label,
            body[data-org-theme] .kpi-overview-label,
            body[data-org-theme] .kpi-stat .label,
            body[data-org-theme] .kpi-progress .progress-label,
            body[data-org-theme] .kpi-period,
            body[data-org-theme] .kpi-card-meta,
            body[data-org-theme] .kpi-empty p,
            body[data-org-theme] .kpi-sub-tab {
                color: var(--org-muted) !important;
            }

            body[data-org-theme] .kpi-value-item,
            body[data-org-theme] .kpi-current-input,
            body[data-org-theme] .kpi-evidence-input,
            body[data-org-theme] .kpi-period,
            body[data-org-theme] .kpi-note {
                background: color-mix(in srgb, var(--org-panel) 82%, var(--org-page-bg)) !important;
                border-color: color-mix(in srgb, var(--org-primary) 16%, #ffffff) !important;
                color: var(--org-text) !important;
            }

            body[data-org-theme] .kpi-note {
                border-left-color: var(--org-primary) !important;
            }

            body[data-org-theme] .kpi-save-btn,
            body[data-org-theme] .kpi-sub-tab.active {
                background: var(--org-primary) !important;
                color: #ffffff !important;
                box-shadow: 0 12px 24px color-mix(in srgb, var(--org-primary) 20%, transparent) !important;
            }

            body[data-org-theme] .kpi-sub-tab:hover {
                background: color-mix(in srgb, var(--org-primary) 10%, #ffffff) !important;
                color: var(--org-primary) !important;
            }

            body[data-org-theme] .kpi-sub-tab.active .tab-count {
                background: rgba(255, 255, 255, 0.24) !important;
                color: #ffffff !important;
            }

            body[data-org-theme] .kpi-sub-tab .tab-count,
            body[data-org-theme] .kpi-status.active,
            body[data-org-theme] .kpi-status.submitted {
                background: color-mix(in srgb, var(--org-primary) 12%, #ffffff) !important;
                color: var(--org-primary) !important;
            }

            body[data-org-theme] .kpi-status.achieved,
            body[data-org-theme] .kpi-value-item .value.achieved,
            body[data-org-theme] .kpi-stat .number.green {
                color: var(--org-accent) !important;
            }

            body[data-org-theme] .kpi-status.achieved {
                background: color-mix(in srgb, var(--org-accent) 14%, #ffffff) !important;
            }

            body[data-org-theme] .kpi-status.reviewed,
            body[data-org-theme] .kpi-status.pending_supervisor,
            body[data-org-theme] .kpi-stat .number.yellow {
                color: color-mix(in srgb, var(--org-accent-warm) 72%, var(--org-primary-dark)) !important;
            }

            body[data-org-theme] .kpi-status.reviewed,
            body[data-org-theme] .kpi-status.pending_supervisor {
                background: color-mix(in srgb, var(--org-accent-warm) 20%, #ffffff) !important;
            }

            body[data-org-theme] .kpi-status.pending_hr {
                background: color-mix(in srgb, var(--org-primary) 10%, #ffffff) !important;
                color: var(--org-primary-dark) !important;
            }

            body[data-org-theme] .kpi-progress .progress-bar {
                background: color-mix(in srgb, var(--org-primary) 12%, #ffffff) !important;
            }

            body[data-org-theme] .kpi-progress .progress-fill.green {
                background: var(--org-accent) !important;
            }

            body[data-org-theme] .kpi-progress .progress-fill.yellow {
                background: var(--org-accent-warm) !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-top-nav {
                background: color-mix(in srgb, var(--org-panel) 96%, var(--org-page-bg)) !important;
                border-bottom-color: color-mix(in srgb, var(--org-primary) 13%, transparent) !important;
                box-shadow: 0 10px 26px color-mix(in srgb, var(--org-primary) 13%, transparent) !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-page-title,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .quick-actions-title,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-card-head h3,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-dashboard-card h3,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .hr-stat-tile span {
                color: var(--org-text) !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-page-title::before {
                background: var(--org-primary) !important;
                box-shadow: 0 8px 18px color-mix(in srgb, var(--org-primary) 24%, transparent) !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-profile-banner {
                background: radial-gradient(ellipse at 85% 15%, #73925233, transparent 55%), linear-gradient(115deg, #173f2e, #2e5439) !important;
                border-color: #2a5039 !important;
                box-shadow: 0 10px 24px #243d2a0c !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-icon-circle.blue,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .menu-button-ref,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .quick-actions-row a,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .quick-actions-row button {
                background: var(--org-primary) !important;
                border-color: color-mix(in srgb, var(--org-panel) 18%, transparent) !important;
                color: #ffffff !important;
                box-shadow: 0 12px 26px color-mix(in srgb, var(--org-primary) 18%, transparent) !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-icon-circle.green {
                background: var(--org-accent) !important;
                color: #ffffff !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-icon-circle.yellow,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-edit-btn {
                background: var(--org-accent-warm) !important;
                border-color: color-mix(in srgb, var(--org-accent-warm) 70%, #ffffff) !important;
                color: var(--org-primary-dark) !important;
            }

            body#staffDashboardPage[data-org-theme].staff-dashboard-reference #welcomeBanner.ref-profile-banner {
                background: radial-gradient(ellipse at 85% 15%, #73925233, transparent 55%), linear-gradient(115deg, #173f2e, #2e5439) !important;
                border-color: #2a5039 !important;
                box-shadow: 0 10px 24px #243d2a0c !important;
            }

            body#staffDashboardPage[data-org-theme].staff-dashboard-reference .quick-actions-row > a {
                color: #ffffff !important;
                border-color: rgba(255, 255, 255, 0.16) !important;
                box-shadow: 0 12px 24px rgba(15, 23, 42, 0.16) !important;
            }

            body#staffDashboardPage[data-org-theme].staff-dashboard-reference .quick-actions-row > a:nth-child(1) {
                background: linear-gradient(135deg, #16a34a, #15803d) !important;
            }

            body#staffDashboardPage[data-org-theme].staff-dashboard-reference .quick-actions-row > a:nth-child(2) {
                background: linear-gradient(135deg, #2563eb, #1d4ed8) !important;
            }

            body#staffDashboardPage[data-org-theme].staff-dashboard-reference .quick-actions-row > a:nth-child(3) {
                background: linear-gradient(135deg, #8b5cf6, #6d28d9) !important;
            }

            body#staffDashboardPage[data-org-theme].staff-dashboard-reference .quick-actions-row > a:nth-child(4) {
                background: linear-gradient(135deg, #f59e0b, #d97706) !important;
            }

            body#staffDashboardPage[data-org-theme].staff-dashboard-reference .quick-actions-row > a:nth-child(5) {
                background: linear-gradient(135deg, #655b7a, #4b425f) !important;
            }

            body#staffDashboardPage[data-org-theme].staff-dashboard-reference .quick-actions-row > a:nth-child(6) {
                background: linear-gradient(135deg, #7a4b4b, #5f3737) !important;
            }

            body#staffDashboardPage[data-org-theme].staff-dashboard-reference .quick-actions-row .quick-symbol {
                background: rgba(255, 255, 255, 0.16) !important;
                border-color: rgba(255, 255, 255, 0.20) !important;
                color: #ffffff !important;
            }

            body#staffDashboardPage[data-org-theme].staff-dashboard-reference .quick-actions-row small {
                color: rgba(255, 255, 255, 0.78) !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-dashboard-card,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .hr-stat-tile,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .chart-shell,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .department-chart-layout,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .legend-row,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .approval-mini-card,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .role-mini-card,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .empty-state-admin,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .dashboard-table-wrap {
                background: var(--org-panel) !important;
                border-color: color-mix(in srgb, var(--org-primary) 14%, #ffffff) !important;
                box-shadow: 0 18px 44px color-mix(in srgb, var(--org-primary) 14%, transparent) !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-dashboard-card::before {
                background: var(--org-primary) !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .hr-stat-tile strong,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .dashboard-mini-table th,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-menu-dot,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-card-action,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .dashboard-mini-table .action-btn,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .dashboard-mini-table .tiny-btn {
                color: var(--org-primary) !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .hr-stat-tile small,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .dashboard-mini-table td {
                color: var(--org-muted) !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-menu-dot,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .dashboard-mini-table th,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-card-action,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .dashboard-mini-table .action-btn,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .dashboard-mini-table .tiny-btn {
                background: color-mix(in srgb, var(--org-primary) 10%, #ffffff) !important;
                border-color: color-mix(in srgb, var(--org-primary) 20%, #ffffff) !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .ref-card-action:hover,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .dashboard-mini-table .action-btn:hover,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .dashboard-mini-table .tiny-btn:hover {
                background: var(--org-primary) !important;
                color: #ffffff !important;
                box-shadow: 0 12px 24px color-mix(in srgb, var(--org-primary) 20%, transparent) !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .hr-stat-card-grid {
                grid-template-columns: repeat(6, minmax(0, 1fr)) !important;
                gap: 10px !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .hr-stat-tile {
                min-width: 0 !important;
                min-height: 84px !important;
                padding: 10px 9px !important;
                overflow: hidden !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .hr-stat-tile strong {
                display: block !important;
                max-width: 100% !important;
                color: var(--org-primary) !important;
                font-size: clamp(14px, 1.15vw, 21px) !important;
                line-height: 1.08 !important;
                letter-spacing: 0 !important;
                white-space: normal !important;
                overflow-wrap: anywhere !important;
                word-break: break-word !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .hr-stat-tile #payrollTotal {
                font-size: clamp(12px, 0.98vw, 17px) !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .hr-stat-tile span {
                display: block !important;
                margin-top: 7px !important;
                color: var(--org-text) !important;
                font-size: 10px !important;
                line-height: 1.18 !important;
                letter-spacing: 0 !important;
                white-space: normal !important;
                overflow-wrap: anywhere !important;
            }

            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .hr-stat-tile small {
                display: block !important;
                margin-top: 3px !important;
                color: var(--org-muted) !important;
                font-size: 9px !important;
                line-height: 1.25 !important;
                white-space: normal !important;
                overflow-wrap: anywhere !important;
            }

            @media (max-width: 1180px) {
                body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .hr-stat-card-grid {
                    grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
                }
            }

            @media (max-width: 640px) {
                body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .hr-stat-card-grid {
                    grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
                }

                body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .hr-stat-tile strong,
            body[data-org-theme].hr-dashboard-reference .hr-staff-layout-dashboard .hr-stat-tile #payrollTotal {
                    font-size: 14px !important;
                }
            }

            /* Keep the fixed green theme flat even where legacy page CSS adds gradients. */
            body[data-org-theme="default-green"],
            body[data-org-theme="default-green"] *,
            body[data-org-theme="default-green"] *::before,
            body[data-org-theme="default-green"] *::after {
                background-image: none !important;
            }

            /* Table content is always black, including nested links, labels, and badges. */
            body[data-org-theme] table,
            body[data-org-theme] table * {
                color: #111827 !important;
                font-family: 'Inter', -apple-system, sans-serif !important;
            }
        `;
        document.head.appendChild(style);
    }

    function applyTheme(themeId) {
        injectStyles();
        const id = normalizeTheme(themeId);
        const theme = THEMES[id];
        const root = document.documentElement;
        Object.entries(theme.colors).forEach(([key, value]) => {
            const cssName = key.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
            root.style.setProperty(`--org-${cssName}`, value);
        });
        if (document.body) {
            document.body.dataset.orgTheme = id;
        } else {
            document.addEventListener('DOMContentLoaded', () => {
                document.body.dataset.orgTheme = id;
            }, { once: true });
        }
        document.documentElement.dataset.orgTheme = id;
        setStorage(LAST_THEME_KEY, id);
        return id;
    }

    function applyCachedTheme() {
        const cached = getStorage(LAST_THEME_KEY);
        return applyTheme(cached || DEFAULT_THEME);
    }

    function refreshThemeCascade() {
        const id = document.documentElement.dataset.orgTheme || getStorage(LAST_THEME_KEY) || DEFAULT_THEME;
        applyTheme(id);
    }

    async function findDatabaseTheme(client, organizationId) {
        if (!client || !organizationId) return '';

        try {
            const { data, error } = await client
                .from('organizations')
                .select('*')
                .eq('id', organizationId)
                .maybeSingle();
            if (error) return '';

            const value = data?.dashboard_theme
                || data?.theme
                || data?.settings?.dashboard_theme
                || data?.settings?.theme;
            if (value) return normalizeTheme(value);
        } catch {}
        return '';
    }

    async function loadForOrganization({ supabaseClient, organizationId, email } = {}) {
        const orgKey = orgStorageKey(organizationId);
        const mailKey = emailStorageKey(email);
        const applied = applyTheme(DEFAULT_THEME);
        setStorage(orgKey, DEFAULT_THEME);
        setStorage(mailKey, DEFAULT_THEME);
        return applied;
    }

    async function updateDatabaseTheme(client, organizationId, themeId) {
        return { global: false, reason: 'Theme selection is disabled. The app uses the default green and white theme.' };
    }

    async function saveForOrganization({ supabaseClient, organizationId, email, themeId } = {}) {
        const cleanTheme = applyTheme(themeId);
        setStorage(orgStorageKey(organizationId), cleanTheme);
        setStorage(emailStorageKey(email), cleanTheme);
        const result = await updateDatabaseTheme(supabaseClient, organizationId, cleanTheme);
        return { ...result, theme: cleanTheme };
    }

    window.HRHubOrgTheme = {
        themes: THEMES,
        defaultTheme: DEFAULT_THEME,
        normalizeTheme,
        applyTheme,
        applyCachedTheme,
        loadForOrganization,
        saveForOrganization,
        refreshThemeCascade,
        getThemeList: () => Object.entries(THEMES).map(([id, theme]) => ({ id, ...theme }))
    };

    applyCachedTheme();
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            refreshThemeCascade();
            setTimeout(refreshThemeCascade, 80);
            setTimeout(refreshThemeCascade, 350);
        }, { once: true });
    } else {
        refreshThemeCascade();
        setTimeout(refreshThemeCascade, 80);
        setTimeout(refreshThemeCascade, 350);
    }
    window.addEventListener('load', () => {
        refreshThemeCascade();
        setTimeout(refreshThemeCascade, 250);
    }, { once: true });
})();
