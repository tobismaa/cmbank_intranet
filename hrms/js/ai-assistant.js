// js/ai-assistant.js
// Role-aware AI assistant widget. The browser never receives the OpenAI API key;
// requests are proxied through the Firebase callable function `aiAssistant`.

(function () {
    if (window.__hrhubAiAssistantLoaded) return;
    window.__hrhubAiAssistantLoaded = true;

    const MAX_HISTORY = 10;
    const MAX_STORED_MESSAGES = 30;
    const MAX_CONVERSATIONS = 8;
    const STORAGE_PREFIX = 'hrhub-ai-assistant-conversations-v1';
    const HISTORY_TABLE = 'ai_assistant_conversations';

    const safeText = (value) => String(value ?? '').replace(/[&<>"']/g, (m) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[m]));

    function injectStyles() {
        if (document.getElementById('aiAssistantStyles')) return;
        const style = document.createElement('style');
        style.id = 'aiAssistantStyles';
        style.textContent = `
            .ai-assistant-root {
                position: fixed;
                right: 0;
                bottom: 68px;
                z-index: 4600;
                font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
                transform: translate3d(0, var(--ai-assistant-lock-y, 0px), 0);
            }

            .ai-assistant-fab {
                min-width: 112px;
                height: 36px;
                padding: 0 11px 0 8px;
                border: 0;
                border-radius: 999px;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 7px;
                background: #111827;
                color: #ffffff;
                box-shadow: 0 12px 24px rgba(17, 24, 39, 0.20);
                cursor: pointer;
                font-size: 11px;
                font-weight: 850;
                letter-spacing: 0;
                transform: translateX(calc(100% - 31px));
                opacity: 0.72;
                transition: transform 180ms ease, opacity 180ms ease, box-shadow 160ms ease, background 160ms ease;
            }

            .ai-assistant-root:hover .ai-assistant-fab,
            .ai-assistant-root.is-open .ai-assistant-fab,
            .ai-assistant-fab:focus-visible {
                transform: translateX(0);
                opacity: 1;
            }

            .ai-assistant-fab:hover {
                background: #14532d;
                box-shadow: 0 14px 28px rgba(22, 42, 90, 0.24);
            }

            .ai-assistant-fab-mark {
                width: 22px;
                height: 22px;
                display: grid;
                place-items: center;
                border-radius: 50%;
                background: #ffbd17;
                color: #14532d;
                font-size: 10px;
                font-weight: 900;
            }

            .ai-assistant-fab-label {
                white-space: nowrap;
            }

            .ai-assistant-panel {
                position: fixed;
                right: 12px;
                bottom: 112px;
                width: min(310px, calc(100vw - 18px));
                height: min(405px, calc(100vh - 130px));
                height: min(405px, calc(100dvh - 130px));
                display: none;
                grid-template-rows: auto minmax(0, 1fr) auto;
                overflow: hidden;
                border: 1px solid #dbe5f3;
                border-radius: 13px;
                background: #f7faff;
                color: #14532d;
                box-shadow: 0 18px 42px rgba(17, 35, 80, 0.18);
                pointer-events: auto;
                box-sizing: border-box;
                transform: translate3d(0, var(--ai-assistant-lock-y, 0px), 0);
            }

            .ai-assistant-panel.open {
                display: grid;
            }

            .ai-assistant-header {
                display: grid;
                grid-template-columns: minmax(0, 1fr);
                align-items: center;
                gap: 6px;
                padding: 8px;
                background: #ffffff;
                color: #fff;
                border-bottom: 1px solid #e6edf8;
                min-width: 0;
            }

            .ai-assistant-header-left {
                min-width: 0;
                display: flex;
                align-items: center;
                gap: 8px;
            }

            .ai-assistant-avatar {
                width: 28px;
                height: 28px;
                flex: 0 0 28px;
                border-radius: 8px;
                display: grid;
                place-items: center;
                background: #14532d;
                color: #ffbd17;
                font-size: 10px;
                font-weight: 900;
                box-shadow: inset 0 0 0 1px rgba(255,255,255,0.12);
            }

            .ai-assistant-title-row {
                display: flex;
                align-items: center;
                gap: 6px;
                min-width: 0;
            }

            .ai-assistant-title {
                display: inline-block;
                min-width: 0;
                color: #101828;
                font-size: 13px;
                font-weight: 900;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .ai-assistant-role {
                flex: 0 0 auto;
                padding: 3px 6px;
                border-radius: 999px;
                background: #eaf6e6;
                color: #338d18;
                font-size: 9px;
                font-weight: 900;
                max-width: 52px;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .ai-assistant-actions {
                display: grid;
                grid-template-columns: minmax(0, 1fr) auto 28px;
                align-items: center;
                gap: 5px;
                width: 100%;
                min-width: 0;
            }

            .ai-assistant-history {
                width: 100%;
                min-width: 0;
                height: 28px;
                border: 1px solid #dbe5f3;
                border-radius: 8px;
                background: #f8fbff;
                color: #24334f;
                font-size: 10px;
                font-weight: 750;
                outline: none;
            }

            .ai-assistant-new {
                height: 28px;
                padding: 0 7px;
                border: 1px solid #dbe5f3;
                border-radius: 8px;
                background: #14532d;
                color: #ffffff;
                cursor: pointer;
                font-size: 10px;
                font-weight: 850;
                white-space: nowrap;
            }

            .ai-assistant-close {
                width: 28px;
                height: 28px;
                min-width: 28px;
                border: 1px solid #dbe5f3;
                border-radius: 8px;
                background: #f5f8ff;
                color: #14532d;
                cursor: pointer;
                font-size: 18px;
                line-height: 1;
            }

            .ai-assistant-body {
                min-height: 0;
                overflow-y: auto;
                overflow-x: hidden;
                padding: 9px 9px 10px;
                background:
                    linear-gradient(180deg, #f8fbff 0%, #eef5ff 100%);
            }

            .ai-assistant-msg {
                margin-bottom: 7px;
                display: flex;
                gap: 6px;
                align-items: flex-end;
                min-width: 0;
            }

            .ai-assistant-msg.user {
                justify-content: flex-end;
            }

            .ai-assistant-msg.assistant::before {
                content: "AI";
                width: 19px;
                height: 19px;
                flex: 0 0 19px;
                display: grid;
                place-items: center;
                border-radius: 50%;
                background: #14532d;
                color: #ffbd17;
                font-size: 8px;
                font-weight: 900;
            }

            .ai-assistant-bubble {
                max-width: 88%;
                min-width: 0;
                padding: 7px 9px;
                border-radius: 8px;
                background: #ffffff;
                color: #24334f;
                border: 1px solid #e3ebf6;
                box-shadow: 0 5px 14px rgba(36, 63, 152, 0.06);
                font-size: 11px;
                line-height: 1.44;
                white-space: pre-wrap;
                overflow-wrap: anywhere;
                word-break: break-word;
            }

            .ai-assistant-msg.user .ai-assistant-bubble {
                background: #16a34a;
                border-color: #16a34a;
                color: #ffffff;
            }

            .ai-assistant-msg.loading .ai-assistant-bubble {
                display: inline-flex;
                align-items: center;
                gap: 8px;
                color: #52647a;
            }

            .ai-assistant-loader {
                width: 14px;
                height: 14px;
                border: 2px solid #dbe5f3;
                border-top-color: #338d18;
                border-radius: 50%;
                animation: aiAssistantSpin 850ms linear infinite;
            }

            @keyframes aiAssistantSpin {
                to { transform: rotate(360deg); }
            }

            .ai-assistant-suggestions {
                display: grid;
                grid-template-columns: 1fr;
                gap: 6px;
                margin: 2px 0 8px 25px;
                min-width: 0;
            }

            .ai-assistant-suggestion {
                width: 100%;
                min-height: 29px;
                padding: 6px 8px;
                border: 1px solid #dfe8f6;
                border-radius: 8px;
                background: #fff;
                color: #14532d;
                cursor: pointer;
                font-size: 10px;
                font-weight: 700;
                text-align: left;
                white-space: normal;
                overflow-wrap: anywhere;
                box-shadow: 0 4px 10px rgba(36, 63, 152, 0.04);
                transition: transform 140ms ease, border-color 140ms ease, color 140ms ease;
            }

            .ai-assistant-suggestion:hover {
                transform: translateY(-1px);
                border-color: #338d18;
                color: #338d18;
            }

            .ai-assistant-footer {
                display: grid;
                grid-template-columns: minmax(0, 1fr) 34px;
                gap: 7px;
                padding: 8px;
                border-top: 1px solid #e6edf8;
                background: #fff;
                min-width: 0;
            }

            .ai-assistant-input {
                width: 100%;
                min-width: 0;
                min-height: 34px;
                max-height: 72px;
                resize: vertical;
                padding: 8px 9px;
                border: 1px solid #dbe5f3;
                border-radius: 9px;
                color: #14532d;
                outline: none;
                font: inherit;
                font-size: 11px;
                line-height: 1.35;
                background: #f9fbff;
                box-sizing: border-box;
            }

            .ai-assistant-input:focus {
                border-color: #16a34a;
                background: #ffffff;
                box-shadow: 0 0 0 3px rgba(36, 63, 152, 0.10);
            }

            .ai-assistant-send {
                width: 34px;
                height: 34px;
                border: 0;
                border-radius: 9px;
                background: #338d18;
                color: #fff;
                cursor: pointer;
                font-weight: 900;
                font-size: 15px;
                line-height: 1;
            }

            .ai-assistant-send:disabled {
                opacity: 0.65;
                cursor: wait;
            }

            @media (max-width: 560px) {
                .ai-assistant-root {
                    position: fixed !important;
                    top: auto !important;
                    right: 0 !important;
                    left: auto !important;
                    bottom: max(68px, calc(env(safe-area-inset-bottom, 0px) + 68px)) !important;
                    z-index: 4600 !important;
                    transform: translate3d(0, var(--ai-assistant-lock-y, 0px), 0) !important;
                }

                .ai-assistant-panel {
                    position: fixed !important;
                    top: auto !important;
                    right: 6px !important;
                    left: auto !important;
                    bottom: max(108px, calc(env(safe-area-inset-bottom, 0px) + 108px)) !important;
                    width: calc(100vw - 12px);
                    height: min(405px, calc(100vh - 124px));
                    height: min(405px, calc(100dvh - 124px));
                    max-height: calc(100dvh - 124px);
                    transform: translate3d(0, var(--ai-assistant-lock-y, 0px), 0) !important;
                }

                .ai-assistant-fab {
                    min-width: 36px;
                    width: 36px;
                    height: 36px;
                    padding: 0;
                    transform: translateX(calc(100% - 22px));
                }

                .ai-assistant-fab-label {
                    display: none;
                }

                .ai-assistant-suggestions {
                    margin-left: 0;
                }

                .ai-assistant-input,
                .ai-assistant-history {
                    font-size: 16px !important;
                }
            }
        `;
        document.head.appendChild(style);
    }

    function detectPortal(explicitPortal) {
        if (explicitPortal) return explicitPortal;
        const path = String(window.location.pathname || '').toLowerCase();
        if (path.includes('/admin/')) return 'admin';
        if (path.includes('/hr/')) return 'hr';
        if (path.includes('/staff/')) return 'staff';
        return 'staff';
    }

    function suggestionsFor(portal) {
        if (portal === 'admin') {
            return [
                'Summarize the current platform status.',
                'What should I check first today?',
                'Draft a message to an organization about onboarding.'
            ];
        }
        if (portal === 'hr') {
            return [
                'Summarize pending HR work.',
                'Draft an announcement to all staff.',
                'What leave or appraisal items need attention?'
            ];
        }
        return [
            'What is my leave status?',
            'Explain my latest payslip.',
            'Help me draft my appraisal comments.'
        ];
    }

    function createShell(portal) {
        injectStyles();
        const root = document.createElement('div');
        root.className = 'ai-assistant-root';
        root.innerHTML = `
            <button type="button" class="ai-assistant-fab" aria-label="Open AI assistant" title="AI Assistant">
                <span class="ai-assistant-fab-mark">AI</span>
                <span class="ai-assistant-fab-label">AI Assistant</span>
            </button>
            <section class="ai-assistant-panel" aria-label="AI assistant">
                <header class="ai-assistant-header">
                    <div class="ai-assistant-header-left">
                        <span class="ai-assistant-avatar">AI</span>
                        <div>
                            <div class="ai-assistant-title-row">
                                <span class="ai-assistant-title">AI Assistant</span>
                                <span class="ai-assistant-role">${safeText(portal.toUpperCase())}</span>
                            </div>
                        </div>
                    </div>
                    <div class="ai-assistant-actions">
                        <select class="ai-assistant-history" aria-label="AI chat history"></select>
                        <button type="button" class="ai-assistant-new" aria-label="Start new AI chat">New</button>
                        <button type="button" class="ai-assistant-close" aria-label="Close AI assistant">&times;</button>
                    </div>
                </header>
                <div class="ai-assistant-body"></div>
                <footer class="ai-assistant-footer">
                    <textarea class="ai-assistant-input" rows="2" placeholder="Ask about this HR system..."></textarea>
                    <button type="button" class="ai-assistant-send" aria-label="Send message" title="Send">&#8593;</button>
                </footer>
            </section>
        `;
        document.body.appendChild(root);

        return {
            root,
            fab: root.querySelector('.ai-assistant-fab'),
            panel: root.querySelector('.ai-assistant-panel'),
            close: root.querySelector('.ai-assistant-close'),
            historySelect: root.querySelector('.ai-assistant-history'),
            newChat: root.querySelector('.ai-assistant-new'),
            body: root.querySelector('.ai-assistant-body'),
            input: root.querySelector('.ai-assistant-input'),
            send: root.querySelector('.ai-assistant-send')
        };
    }

    function installViewportLock(entries = []) {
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
                rows.forEach(({ el, varName }) => {
                    el.style.removeProperty(varName);
                    delete el.dataset.viewportLockY;
                });
                return;
            }

            const viewportHeight = window.visualViewport?.height || window.innerHeight || document.documentElement.clientHeight || 0;
            rows.forEach(({ el, varName, bottom = 0 }) => {
                if (!document.documentElement.contains(el)) return;
                const rect = el.getBoundingClientRect();
                if (!rect.height || !viewportHeight) return;
                const desiredBottom = viewportHeight - bottom;
                const current = Number(el.dataset.viewportLockY || 0);
                const delta = desiredBottom - rect.bottom;
                if (Math.abs(delta) <= 1) return;
                const next = current + delta;
                el.dataset.viewportLockY = String(next);
                el.style.setProperty(varName, `${next}px`);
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

    function markNoBusy(root) {
        root.querySelectorAll('button').forEach((button) => {
            button.dataset.noBusy = 'true';
            button.dataset.aiAssistantControl = 'true';
        });
    }

    function storageKey(portal) {
        return `${STORAGE_PREFIX}:${portal}`;
    }

    function normalizeConversations(value) {
        const rows = Array.isArray(value) ? value : [];
        return rows
            .filter((item) => item && typeof item.id === 'string' && Array.isArray(item.messages))
            .map((item) => ({
                id: item.id,
                createdAt: Number(item.createdAt) || Date.parse(item.created_at || '') || Date.now(),
                updatedAt: Number(item.updatedAt) || Date.parse(item.updated_at || item.created_at || '') || Date.now(),
                messages: item.messages
                    .filter((message) => message && (message.role === 'user' || message.role === 'assistant'))
                    .map((message) => ({
                        role: message.role,
                        content: String(message.content || '').slice(0, 6000)
                    }))
                    .slice(-MAX_STORED_MESSAGES)
            }))
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .slice(0, MAX_CONVERSATIONS);
    }

    function makeConversation(messages = []) {
        const now = Date.now();
        return {
            id: `chat-${now}-${Math.random().toString(16).slice(2)}`,
            createdAt: now,
            updatedAt: now,
            messages
        };
    }

    function conversationTitle(conversation) {
        const firstUserMessage = conversation?.messages?.find((message) => message.role === 'user')?.content;
        if (!firstUserMessage) return 'New chat';
        return firstUserMessage.length > 28 ? `${firstUserMessage.slice(0, 28)}...` : firstUserMessage;
    }

    function loadConversations(portal) {
        try {
            const parsed = JSON.parse(localStorage.getItem(storageKey(portal)) || '[]');
            return normalizeConversations(parsed);
        } catch {
            return [];
        }
    }

    function saveConversations(portal, conversations) {
        try {
            const compact = conversations
                .map((conversation) => ({
                    ...conversation,
                    messages: conversation.messages.slice(-MAX_STORED_MESSAGES)
                }))
                .sort((a, b) => b.updatedAt - a.updatedAt)
                .slice(0, MAX_CONVERSATIONS);
            localStorage.setItem(storageKey(portal), JSON.stringify(compact));
        } catch {}
    }

    function isMissingHistoryTableError(error) {
        const code = String(error?.code || '').toUpperCase();
        const message = String(error?.message || error?.details || '').toLowerCase();
        return ['PGRST205', '42P01'].includes(code)
            || (message.includes(HISTORY_TABLE) && (message.includes('not found') || message.includes('does not exist') || message.includes('schema cache')));
    }

    function mergeConversations(primary, secondary) {
        const byId = new Map();
        [...(primary || []), ...(secondary || [])].forEach((conversation) => {
            if (!conversation?.id) return;
            const existing = byId.get(conversation.id);
            if (!existing || Number(conversation.updatedAt || 0) >= Number(existing.updatedAt || 0)) {
                byId.set(conversation.id, conversation);
            }
        });
        return normalizeConversations(Array.from(byId.values()));
    }

    async function getHistoryIdentity(client) {
        const { data: { session } = {} } = await client.auth.getSession();
        const email = String(session?.user?.email || window.userEmail || '').trim().toLowerCase();
        if (!email) return null;

        let organizationId = window.currentStaff?.organization_id || window.currentOrganizationId || null;
        if (!organizationId) {
            try {
                const { data } = await client
                    .from('staff')
                    .select('organization_id')
                    .eq('email', email)
                    .maybeSingle();
                organizationId = data?.organization_id || null;
            } catch {}
        }

        return { email, organizationId };
    }

    async function loadDatabaseConversations(portal) {
        const client = await ensureClient();
        if (!client?.from || !client?.auth?.getSession) return null;
        const identity = await getHistoryIdentity(client);
        if (!identity?.email) return null;

        const { data, error } = await client
            .from(HISTORY_TABLE)
            .select('id, messages, created_at, updated_at')
            .eq('user_email', identity.email)
            .eq('portal', portal)
            .order('updated_at', { ascending: false })
            .limit(MAX_CONVERSATIONS);

        if (error) {
            if (isMissingHistoryTableError(error)) return null;
            throw error;
        }

        return {
            identity,
            conversations: normalizeConversations(data || [])
        };
    }

    async function saveDatabaseConversations(portal, conversations, identity) {
        if (!identity?.email) return;
        const client = await ensureClient();
        if (!client?.from) return;

        const rows = normalizeConversations(conversations).map((conversation) => ({
            id: conversation.id,
            portal,
            user_email: identity.email,
            organization_id: identity.organizationId || null,
            title: conversationTitle(conversation),
            messages: conversation.messages.slice(-MAX_STORED_MESSAGES),
            updated_at: new Date(Number(conversation.updatedAt || Date.now())).toISOString()
        }));
        if (!rows.length) return;

        const { error } = await client
            .from(HISTORY_TABLE)
            .upsert(rows, { onConflict: 'id' });
        if (error) throw error;
    }

    function renderHistory(ui, conversations, activeConversationId) {
        ui.historySelect.innerHTML = conversations
            .map((conversation) => `<option value="${safeText(conversation.id)}">${safeText(conversationTitle(conversation))}</option>`)
            .join('');
        ui.historySelect.value = activeConversationId;
    }

    function renderSuggestions(portal) {
        return `
            <div class="ai-assistant-suggestions">
                ${suggestionsFor(portal)
                    .map((text) => `<button type="button" class="ai-assistant-suggestion">${safeText(text)}</button>`)
                    .join('')}
            </div>
        `;
    }

    function renderConversation(ui, portal, conversation) {
        const messages = conversation?.messages || [];
        const messageHtml = messages
            .map((message) => `
                <div class="ai-assistant-msg ${message.role === 'user' ? 'user' : 'assistant'}">
                    <div class="ai-assistant-bubble">${safeText(message.content)}</div>
                </div>
            `)
            .join('');

        ui.body.innerHTML = `
            <div class="ai-assistant-msg assistant">
                <div class="ai-assistant-bubble">Ask me to summarize records, explain HR data, draft messages, or guide you through work in this portal.</div>
            </div>
            ${messageHtml}
            ${messages.length ? '' : renderSuggestions(portal)}
        `;
        ui.body.scrollTop = ui.body.scrollHeight;
    }

    function addMessage(ui, role, text) {
        const node = document.createElement('div');
        node.className = `ai-assistant-msg ${role === 'user' ? 'user' : 'assistant'}`;
        node.innerHTML = `<div class="ai-assistant-bubble">${safeText(text)}</div>`;
        ui.body.appendChild(node);
        ui.body.scrollTop = ui.body.scrollHeight;
        return node;
    }

    async function ensureClient() {
        if (window.firebaseReady) {
            try { await window.firebaseReady; } catch {}
        }
        return window.firebaseClient?.functions?.invoke ? window.firebaseClient : null;
    }

    async function describeAssistantError(err) {
        const fallback = err?.message || 'The AI assistant is not available right now. Please try again later.';
        const context = err?.context;

        if (context && typeof context.json === 'function') {
            try {
                const payload = await context.json();
                if (payload?.error) return String(payload.error);
            } catch {}
        }

        if (context?.status === 404 || /failed to send a request/i.test(fallback)) {
            return 'The AI assistant is unavailable. Please contact your administrator.';
        }

        if (context?.status === 401 || context?.status === 403) {
            return 'Your session is not authorized for the AI assistant. Please sign in again.';
        }

        return fallback;
    }

    async function init(options = {}) {
        // Temporarily disabled; keep the implementation available for re-enabling later.
        const assistantEnabled = false;
        if (!assistantEnabled) return;
        if (window.__hrhubAiAssistantInit) return;
        window.__hrhubAiAssistantInit = true;

        const portal = detectPortal(options.portal);
        const ui = createShell(portal);
        const refreshViewportLock = installViewportLock([
            { el: ui.root, varName: '--ai-assistant-lock-y', bottom: 68 },
            { el: ui.panel, varName: '--ai-assistant-lock-y', bottom: 108 }
        ]);
        markNoBusy(ui.root);
        let conversations = loadConversations(portal);
        const databaseHistory = { enabled: false, identity: null };

        try {
            const remote = await loadDatabaseConversations(portal);
            if (remote) {
                databaseHistory.enabled = true;
                databaseHistory.identity = remote.identity;
                conversations = mergeConversations(remote.conversations, conversations);
                if (conversations.length) {
                    saveConversations(portal, conversations);
                    await saveDatabaseConversations(portal, conversations, databaseHistory.identity);
                }
            }
        } catch (error) {
            console.warn('AI assistant database history warning:', error);
        }

        if (!conversations.length) conversations = [makeConversation()];
        let activeConversationId = conversations[0].id;
        let open = false;
        let activePending = null;

        const activeConversation = () => conversations.find((conversation) => conversation.id === activeConversationId) || conversations[0];

        const persist = () => {
            conversations = conversations
                .sort((a, b) => b.updatedAt - a.updatedAt)
                .slice(0, MAX_CONVERSATIONS);
            saveConversations(portal, conversations);
            if (databaseHistory.enabled) {
                saveDatabaseConversations(portal, conversations, databaseHistory.identity)
                    .catch((error) => console.warn('AI assistant history sync warning:', error));
            }
            renderHistory(ui, conversations, activeConversationId);
        };

        const startNewChat = () => {
            const conversation = makeConversation();
            conversations.unshift(conversation);
            activeConversationId = conversation.id;
            activePending = null;
            persist();
            renderConversation(ui, portal, conversation);
            ui.input.value = '';
            ui.input.focus();
        };

        const switchChat = (id) => {
            const conversation = conversations.find((item) => item.id === id);
            if (!conversation) return;
            activeConversationId = conversation.id;
            activePending = null;
            renderConversation(ui, portal, conversation);
            resetControls();
            if (open) ui.input.focus();
        };

        const setOpen = (next) => {
            open = !!next;
            ui.root.classList.toggle('is-open', open);
            ui.panel.classList.toggle('open', open);
            ui.panel.setAttribute('aria-hidden', String(!open));
            ui.fab.setAttribute('aria-expanded', String(open));
            ui.fab.disabled = false;
            refreshViewportLock();
            if (open) setTimeout(() => ui.input.focus(), 0);
        };

        const resetControls = () => {
            ui.fab.disabled = false;
            ui.close.disabled = false;
            ui.newChat.disabled = false;
            ui.historySelect.disabled = false;
            ui.send.disabled = false;
        };

        const closePanel = (event) => {
            event?.preventDefault?.();
            event?.stopPropagation?.();
            if (activePending) {
                activePending.classList.remove('loading');
                const bubble = activePending.querySelector('.ai-assistant-bubble');
                if (bubble && /Checking workspace/i.test(bubble.textContent || '')) {
                    bubble.textContent = 'Still waiting for the assistant response. You can reopen this panel or try again.';
                }
                activePending = null;
            }
            resetControls();
            setOpen(false);
        };

        const ask = async (text) => {
            const message = String(text || ui.input.value || '').trim();
            if (!message) return;

            const conversation = activeConversation();
            if (!conversation) startNewChat();
            ui.input.value = '';
            ui.body.querySelector('.ai-assistant-suggestions')?.remove();
            addMessage(ui, 'user', message);
            const requestHistory = (conversation.messages || []).slice(-MAX_HISTORY);
            conversation.messages.push({ role: 'user', content: message });
            conversation.messages = conversation.messages.slice(-MAX_STORED_MESSAGES);
            conversation.updatedAt = Date.now();
            persist();

            const pending = addMessage(ui, 'assistant', 'Checking workspace...');
            activePending = pending;
            pending.classList.add('loading');
            const pendingBubble = pending.querySelector('.ai-assistant-bubble');
            if (pendingBubble) {
                pendingBubble.innerHTML = '<span class="ai-assistant-loader" aria-hidden="true"></span><span>Checking workspace...</span>';
            }
            ui.send.disabled = true;

            try {
                const client = await ensureClient();
                if (!client?.functions?.invoke) {
                    throw new Error('The Firebase client is unavailable. Reload the page and try again.');
                }

                const request = client.functions.invoke('ai-assistant', {
                    body: {
                        portal,
                        message,
                        history: requestHistory,
                        page: {
                            title: document.title || '',
                            path: window.location.pathname || ''
                        }
                    }
                });
                const timeout = new Promise((_, reject) => {
                    setTimeout(() => reject(new Error('The AI assistant took too long to respond. Please try again.')), 45000);
                });

                const { data, error } = await Promise.race([request, timeout]);

                if (error) throw error;
                const reply = data?.reply || data?.message || 'I could not generate a response.';
                pending.classList.remove('loading');
                pending.querySelector('.ai-assistant-bubble').textContent = reply;
                if (activePending === pending) activePending = null;
                const currentConversation = conversations.find((item) => item.id === conversation.id);
                if (currentConversation) {
                    currentConversation.messages.push({ role: 'assistant', content: reply });
                    currentConversation.messages = currentConversation.messages.slice(-MAX_STORED_MESSAGES);
                    currentConversation.updatedAt = Date.now();
                    persist();
                }
            } catch (err) {
                console.warn('AI assistant warning:', err);
                pending.classList.remove('loading');
                const errorText = await describeAssistantError(err);
                pending.querySelector('.ai-assistant-bubble').textContent = errorText;
                if (activePending === pending) activePending = null;
                const currentConversation = conversations.find((item) => item.id === conversation.id);
                if (currentConversation) {
                    currentConversation.messages.push({ role: 'assistant', content: errorText });
                    currentConversation.messages = currentConversation.messages.slice(-MAX_STORED_MESSAGES);
                    currentConversation.updatedAt = Date.now();
                    persist();
                }
            } finally {
                resetControls();
                if (open) ui.input.focus();
                ui.body.scrollTop = ui.body.scrollHeight;
            }
        };

        ui.fab.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            resetControls();
            setOpen(!open);
        });
        ui.close.addEventListener('click', closePanel);
        ui.newChat.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            resetControls();
            startNewChat();
        });
        ui.historySelect.addEventListener('change', (event) => {
            event.preventDefault();
            event.stopPropagation();
            switchChat(event.target.value);
        });
        ui.send.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            ask();
        });
        ui.input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.stopPropagation();
                ask();
            }
        });
        ui.body.addEventListener('click', (event) => {
            const button = event.target.closest('.ai-assistant-suggestion');
            if (button) {
                event.preventDefault();
                event.stopPropagation();
                ask(button.textContent || '');
            }
        });

        persist();
        renderConversation(ui, portal, activeConversation());
        window.__openAiAssistant = () => setOpen(true);
    }

    window.HRHubAIAssistant = { init };
})();
