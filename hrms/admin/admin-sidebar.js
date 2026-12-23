// admin-sidebar.js
// Single shared topbar renderer for all super-admin pages.
(function () {
    if (window.__adminSidebarRendered) return;
    window.__adminSidebarRendered = true;

    function activePage() {
        try {
            return (window.location.pathname.split('/').pop() || '').toLowerCase();
        } catch {
            return '';
        }
    }

    function item(href, icon, label, current) {
        const isActive = href.toLowerCase() === current;
        return `<a class="${isActive ? 'active' : ''}" href="${href}" title="${label}"><span class="admin-nav-icon">${icon}</span><span>${label}</span></a>`;
    }

    function renderTopbar(main, current) {
        if (!main || document.querySelector('.admin-ref-topbar')) return;

        main.insertAdjacentHTML('afterbegin', `
            <header class="admin-ref-topbar">
                <button class="admin-menu-button" type="button" data-admin-menu-toggle aria-label="Open navigation" aria-expanded="false">&#9776;</button>

                <a class="admin-ref-brand" href="admin-dashboard.html" aria-label="HR Admin Dashboard"><span class="hr-brand-identity"><span class="hr-brand-monogram" aria-hidden="true">HR</span><span class="hr-brand-label">CMBank HRIS</span></span></a>

                <nav class="admin-ref-toplinks nav-menu" aria-label="Admin navigation">
                    ${item('admin-dashboard.html', '&#128202;', 'Dashboard', current)}
                    ${item('admin-organizations.html', '&#127970;', 'Organizations', current)}
                    ${item('admin-staff.html', '&#128101;', 'All Staff', current)}
                    ${item('admin-subscriptions.html', '&#128176;', 'Subscriptions', current)}
                    ${item('admin-reports.html', '&#128200;', 'Reports', current)}
                    ${item('admin-settings.html', '&#9881;', 'Settings', current)}
                </nav>

                <div class="admin-ref-actions">
                    <button type="button" class="admin-ref-icon green" data-chat-open="true" aria-label="Support" title="Support">
                        &#128172;
                        <span class="ref-icon-badge" data-chat-badge style="display:none;">0</span>
                    </button>
                    <div class="admin-ref-profile" id="userInfo">Loading...</div>
                    <button type="button" class="admin-ref-icon blue logout-button" id="logout" aria-label="Logout" title="Logout">Logout</button>
                </div>
            </header>
        `);
    }

    function render() {
        const main = document.querySelector('.main-content');
        if (!main) return;
        const current = activePage();
        const container = document.querySelector('.dashboard-container');
        if (container) container.classList.add('modern');
        document.body.classList.add('admin-topbar-shell');
        document.body.classList.remove('admin-ref-sidebar-shell');

        const sidebar = document.querySelector('nav.sidebar');
        if (sidebar) sidebar.remove();

        renderTopbar(main, current);

        loadSidebarUserInfo();
        bindLogout();
        bindSupportButton();
        ensureTopbarMobileToggle();
        ensureChat();
        ensureAIAssistant();
    }

    async function loadSidebarUserInfo() {
        try {
            const infoEl = document.getElementById('userInfo');
            if (!infoEl) return;
            const client = (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
            if (!client) return;

            const { data: { session } } = await client.auth.getSession();
            const email = session?.user?.email;
            if (!email) {
                infoEl.textContent = 'Super Admin';
                return;
            }

            const { data: admin } = await client
                .from('admins')
                .select('name, email')
                .eq('email', email)
                .maybeSingle();

            const displayName = admin?.name || 'Super Admin';
            const displayEmail = admin?.email || email;
            infoEl.innerHTML = `
                <strong>${displayName}</strong>
                <span>${displayEmail}</span>
            `;
        } catch (e) {
            const infoEl = document.getElementById('userInfo');
            if (infoEl) infoEl.textContent = 'Super Admin';
            console.warn('Admin sidebar user info warning:', e);
        }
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
                console.warn('Admin logout warning:', err);
            } finally {
                window.location.href = '../../index.html?login=1';
            }
        });
    }

    function ensureTopbarMobileToggle() {
        const button = document.querySelector('[data-admin-menu-toggle]');
        const nav = document.querySelector('.admin-ref-toplinks');
        if (!button || !nav || button.dataset.bound === 'true') return;

        button.dataset.bound = 'true';
        button.addEventListener('click', () => {
            const isOpen = document.body.classList.toggle('sidebar-open');
            button.setAttribute('aria-expanded', String(isOpen));
        });

        nav.querySelectorAll('a').forEach((link) => {
            link.addEventListener('click', () => {
                document.body.classList.remove('sidebar-open');
                button.setAttribute('aria-expanded', 'false');
            });
        });

        window.addEventListener('resize', () => {
            if (window.innerWidth > 768) {
                document.body.classList.remove('sidebar-open');
                button.setAttribute('aria-expanded', 'false');
            }
        });
    }

    function ensureChat() {
        if (window.__adminChatInit) return;
        window.__adminChatInit = true;

        const start = async () => {
            const client = (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
            if (!client || !window.ChatWidget) return;
            try {
                await window.ChatWidget.initForAdmin({ supabaseClient: client });
            } catch (e) {
                console.warn('Admin chat init warning:', e);
            }
        };

        if (window.ChatWidget) {
            start();
        } else {
            console.warn('Admin chat widget is not available on this page.');
        }
    }

    function ensureAIAssistant() {
        if (window.__adminAiAssistantInit) return;
        window.__adminAiAssistantInit = true;

        const start = async () => {
            try {
                if (window.HRHubAIAssistant) {
                    await window.HRHubAIAssistant.init({ portal: 'admin' });
                }
            } catch (e) {
                console.warn('Admin AI assistant init warning:', e);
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

    function bindSupportButton() {
        const button = document.querySelector('[data-chat-open="true"]');
        if (!button || button.dataset.bound === 'true') return;
        button.dataset.bound = 'true';
        button.addEventListener('click', async (e) => {
            e.preventDefault();
            try {
                if (!window.__openSupportChat) {
                    ensureChat();
                    setTimeout(() => {
                        try {
                            if (window.__openSupportChat) {
                                window.__openSupportChat();
                            } else {
                                alert('Support chat is not available right now. Please refresh and try again.');
                            }
                        } catch {}
                    }, 450);
                    return;
                }
                window.__openSupportChat();
            } catch (err) {
                console.warn('Admin support button warning:', err);
            }
        });
    }

    function ensureMobileToggle(sidebar) {
        if (!document.querySelector('.sidebar-overlay')) {
            const overlay = document.createElement('div');
            overlay.className = 'sidebar-overlay';
            overlay.addEventListener('click', () => document.body.classList.remove('sidebar-open'));
            document.body.appendChild(overlay);
        }

        if (!document.querySelector('.sidebar-toggle-btn')) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'sidebar-toggle-btn';
            btn.setAttribute('aria-label', 'Menu');
            btn.textContent = '\u2261';
            btn.addEventListener('click', () => document.body.classList.toggle('sidebar-open'));
            document.body.appendChild(btn);
        }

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

        sidebar.querySelectorAll('a').forEach(a => {
            a.addEventListener('click', () => {
                try { document.body.classList.remove('sidebar-open'); } catch {}
            });
        });

        window.addEventListener('resize', () => {
            if (window.innerWidth > 768) document.body.classList.remove('sidebar-open');
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', render);
    } else {
        render();
    }
})();

