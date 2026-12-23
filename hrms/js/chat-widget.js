// js/chat-widget.js
// Lightweight live support chat between Super Admin and HR (per organization)

(function () {
    const SESSION_PREFIX = '__SESSION__::';

    const safeText = (value) => String(value ?? '').replace(/[&<>"']/g, (m) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[m]));

    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    const formatTime = (iso) => {
        try {
            return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        } catch {
            return '';
        }
    };

    const dayRange = () => {
        const now = new Date();
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
        const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
        return { startIso: start.toISOString(), endIso: end.toISOString() };
    };

    async function getSessionEmail(supabaseClient) {
        const { data: { session } } = await supabaseClient.auth.getSession();
        return session?.user?.email || '';
    }

    function parseSessionEvent(body) {
        const raw = String(body || '');
        if (!raw.startsWith(SESSION_PREFIX)) return null;
        try {
            const payload = JSON.parse(raw.slice(SESSION_PREFIX.length));
            if (!payload || typeof payload !== 'object') return null;
            return payload;
        } catch {
            return null;
        }
    }

    function createShell({ mode }) {
        const root = document.createElement('div');
        root.className = 'chat-widget';
        root.innerHTML = `
            <button type="button" class="chat-fab" id="chatFab" aria-label="Open chat">
                <span class="chat-fab__icon" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                        <path d="M7.5 20.5c-.6 0-1.17-.24-1.59-.66-.42-.42-.66-.99-.66-1.59V6.75c0-.6.24-1.17.66-1.59.42-.42.99-.66 1.59-.66h9c.6 0 1.17.24 1.59.66.42.42.66.99.66 1.59v6.75c0 .6-.24 1.17-.66 1.59-.42.42-.99.66-1.59.66H12.2l-3.1 2.6c-.46.39-1.04.6-1.64.6Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                </span>
                <span class="chat-fab__label">Support</span>
                <span class="chat-fab__badge" id="chatUnreadBadge" style="display:none;">0</span>
            </button>
            <section class="chat-panel" id="chatPanel" aria-label="Support chat">
                <header class="chat-header">
                    <div class="chat-header__left">
                        <div class="chat-title">Support</div>
                        <div class="chat-subtitle" id="chatSubtitle">${mode === 'admin' ? 'Select an organization' : 'Support'}</div>
                    </div>
                    <div class="chat-header__right">
                        ${mode === 'admin' ? '<select class="chat-org-select" id="chatOrgSelect" aria-label="Organization"></select>' : ''}
                        ${mode === 'admin' ? '<button type="button" class="chat-end-session" id="chatEndSession">End Session</button>' : ''}
                        <button type="button" class="chat-close" id="chatClose" aria-label="Close chat">&times;</button>
                    </div>
                </header>
                <div class="chat-body" id="chatBody">
                    <div class="chat-empty" id="chatEmpty">Loading...</div>
                </div>
                <footer class="chat-footer">
                    <textarea class="chat-input" id="chatInput" rows="2" placeholder="Type a message..."></textarea>
                    <button type="button" class="btn btn-primary chat-send" id="chatSend">Send</button>
                </footer>
            </section>
        `;
        document.body.appendChild(root);

        return {
            root,
            fab: root.querySelector('#chatFab'),
            panel: root.querySelector('#chatPanel'),
            close: root.querySelector('#chatClose'),
            body: root.querySelector('#chatBody'),
            empty: root.querySelector('#chatEmpty'),
            input: root.querySelector('#chatInput'),
            send: root.querySelector('#chatSend'),
            subtitle: root.querySelector('#chatSubtitle'),
            orgSelect: root.querySelector('#chatOrgSelect'),
            endSession: root.querySelector('#chatEndSession'),
            badge: root.querySelector('#chatUnreadBadge')
        };
    }

    function renderSystemRow(text) {
        return `<div class="chat-system">${safeText(text)}</div>`;
    }

    function renderTypingRow(text) {
        return `<div class="chat-typing" id="chatTypingRow">${safeText(text || 'Support is typing...')}</div>`;
    }

    function renderMessageRow({ msg, selfEmail }) {
        const mine = (msg?.sender_email || '').toLowerCase() === (selfEmail || '').toLowerCase();
        const who = msg?.sender_role === 'admin' ? 'Support' : 'HR';
        return `
            <div class="chat-msg ${mine ? 'mine' : 'theirs'}">
                <div class="chat-msg__meta">
                    <span class="chat-msg__who">${safeText(who)}</span>
                    <span class="chat-msg__time">${safeText(formatTime(msg?.created_at))}</span>
                </div>
                <div class="chat-msg__bubble">${safeText(msg?.body || '')}</div>
            </div>
        `;
    }

    function scrollToBottom(el) {
        try { el.scrollTop = el.scrollHeight; } catch {}
    }

    function removeTyping(ui) {
        const t = ui.body.querySelector('#chatTypingRow');
        if (t) t.remove();
    }

    function latestAssignment(rows, orgId) {
        const events = (rows || [])
            .map(r => ({ row: r, ev: parseSessionEvent(r.body) }))
            .filter(x => x.ev && x.ev.type === 'assigned' && Number(x.ev.organization_id) === Number(orgId));
        if (!events.length) return null;
        return events[events.length - 1].ev;
    }

    function latestSessionEnded(rows, orgId) {
        const events = (rows || [])
            .map(r => ({ row: r, ev: parseSessionEvent(r.body) }))
            .filter(x => x.ev && x.ev.type === 'ended' && Number(x.ev.organization_id) === Number(orgId));
        if (!events.length) return null;
        return events[events.length - 1].ev;
    }

    async function loadAdmins(supabaseClient) {
        const { data, error } = await supabaseClient
            .from('admins')
            .select('name,email')
            .order('name', { ascending: true });
        if (error) throw error;
        return (data || []).filter(a => a.email);
    }

    async function pickLeastAssignedAdminToday({ supabaseClient, admins }) {
        const counts = new Map(admins.map(a => [String(a.email).toLowerCase(), 0]));
        const { startIso, endIso } = dayRange();

        const { data, error } = await supabaseClient
            .from('chat_messages')
            .select('body, created_at')
            .gte('created_at', startIso)
            .lt('created_at', endIso)
            .order('created_at', { ascending: true })
            .limit(5000);
        if (error) throw error;

        (data || []).forEach(r => {
            const ev = parseSessionEvent(r.body);
            if (!ev || ev.type !== 'assigned') return;
            const email = String(ev.agent_email || '').toLowerCase();
            if (!counts.has(email)) return;
            counts.set(email, (counts.get(email) || 0) + 1);
        });

        let picked = admins[0] || null;
        admins.forEach(a => {
            if (!picked) {
                picked = a;
                return;
            }
            const ca = counts.get(String(a.email).toLowerCase()) || 0;
            const cp = counts.get(String(picked.email).toLowerCase()) || 0;
            if (ca < cp) picked = a;
        });
        return picked;
    }

    async function insertSessionEvent({ supabaseClient, orgId, senderEmail, senderRole, payload }) {
        const body = SESSION_PREFIX + JSON.stringify(payload);
        const { error } = await supabaseClient
            .from('chat_messages')
            .insert([{
                organization_id: orgId,
                sender_email: senderEmail,
                sender_role: senderRole,
                body
            }]);
        if (error) throw error;
    }

    async function initCommon({ supabaseClient, mode }) {
        const ui = createShell({ mode });

        let open = false;
        let unread = 0;
        let channel = null;
        let currentOrgId = null;
        let currentOrgName = '';
        let selfEmail = '';
        let cachedRows = [];
        let assignInProgress = false;

        const getExternalBadges = () => Array.from(document.querySelectorAll('[data-chat-badge]'));
        const hasExternalTriggers = () => !!document.querySelector('[data-chat-open="true"]');

        const syncFabVisibility = () => {
            ui.fab.style.display = hasExternalTriggers() ? 'none' : '';
        };
        syncFabVisibility();
        setTimeout(syncFabVisibility, 0);
        setTimeout(syncFabVisibility, 250);

        const setUnread = (n) => {
            unread = Math.max(0, Number(n) || 0);
            if (unread > 0) {
                ui.badge.style.display = 'inline-flex';
                ui.badge.textContent = String(unread);
                getExternalBadges().forEach(b => {
                    b.style.display = 'inline-flex';
                    b.textContent = String(unread);
                });
            } else {
                ui.badge.style.display = 'none';
                ui.badge.textContent = '0';
                getExternalBadges().forEach(b => {
                    b.style.display = 'none';
                    b.textContent = '0';
                });
            }
        };

        const setOpen = (next) => {
            open = !!next;
            ui.panel.classList.toggle('open', open);
            ui.fab.setAttribute('aria-expanded', open ? 'true' : 'false');
            if (open) setUnread(0);
        };

        try {
            window.__openSupportChat = () => setOpen(true);
            window.__closeSupportChat = () => setOpen(false);
            window.__toggleSupportChat = () => setOpen(!open);
        } catch {}

        const setSubtitle = () => {
            const assign = latestAssignment(cachedRows, currentOrgId);
            const ended = latestSessionEnded(cachedRows, currentOrgId);
            const assignedStillOpen = assign && (!ended || new Date(assign.assigned_at || 0).getTime() > new Date(ended.ended_at || 0).getTime());
            if (mode === 'admin') {
                const agent = assignedStillOpen?.agent_name ? ` | Agent: ${assignedStillOpen.agent_name}` : '';
                ui.subtitle.textContent = currentOrgName ? `Organization: ${currentOrgName}${agent}` : 'Select an organization';
            } else {
                const agent = assignedStillOpen?.agent_name ? `Agent: ${assignedStillOpen.agent_name}` : 'Waiting for assignment';
                ui.subtitle.textContent = currentOrgName ? `${currentOrgName} | ${agent}` : 'Support';
            }
        };

        ui.fab.addEventListener('click', () => setOpen(!open));
        ui.close.addEventListener('click', () => setOpen(false));

        document.addEventListener('click', (e) => {
            const trigger = e.target?.closest?.('[data-chat-open="true"]');
            if (!trigger) return;
            e.preventDefault();
            setOpen(true);
        });

        async function loadMessages(orgId) {
            ui.body.innerHTML = '<div class="chat-empty">Loading...</div>';
            try {
                const { data, error } = await supabaseClient
                    .from('chat_messages')
                    .select('*')
                    .eq('organization_id', orgId)
                    .order('created_at', { ascending: true })
                    .limit(500);

                if (error) {
                    if (error.code === 'PGRST205') {
                        ui.body.innerHTML = '<div class="chat-empty">Chat not configured. Run SQL setup section 6.</div>';
                        return;
                    }
                    throw error;
                }

                cachedRows = data || [];
                setSubtitle();

                const visibleRows = cachedRows.filter(r => !parseSessionEvent(r.body));
                if (!visibleRows.length) {
                    ui.body.innerHTML = '<div class="chat-empty">No messages yet. Start a support conversation.</div>';
                    return;
                }

                ui.body.innerHTML = visibleRows.map((m) => renderMessageRow({ msg: m, selfEmail })).join('');
                scrollToBottom(ui.body);
            } catch (e) {
                console.warn('Chat load error:', e);
                ui.body.innerHTML = '<div class="chat-empty">Unable to load chat messages.</div>';
            }
        }

        function subscribe(orgId) {
            if (channel) {
                try { supabaseClient.removeChannel(channel); } catch {}
            }

            channel = supabaseClient
                .channel(`chat:${orgId}`)
                .on('postgres_changes', {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'chat_messages',
                    filter: `organization_id=eq.${orgId}`
                }, (payload) => {
                    const msg = payload?.new;
                    if (!msg) return;

                    cachedRows.push(msg);
                    setSubtitle();

                    const sessionEvent = parseSessionEvent(msg.body);
                    if (sessionEvent) {
                        if (sessionEvent.type === 'ended') {
                            if (ui.body.querySelector('.chat-empty')) ui.body.innerHTML = '';
                            ui.body.insertAdjacentHTML('beforeend', renderSystemRow('Support session ended. Send a new message to start again.'));
                            if (open) scrollToBottom(ui.body);
                        }
                        return;
                    }

                    const html = renderMessageRow({ msg, selfEmail });
                    if (ui.body.querySelector('.chat-empty')) ui.body.innerHTML = '';
                    ui.body.insertAdjacentHTML('beforeend', html);
                    if (open) scrollToBottom(ui.body);
                    else {
                        const mine = (msg?.sender_email || '').toLowerCase() === (selfEmail || '').toLowerCase();
                        if (!mine) setUnread(unread + 1);
                    }
                })
                .subscribe();
        }

        async function setOrg(orgId, orgName) {
            currentOrgId = orgId;
            currentOrgName = orgName || '';
            await loadMessages(currentOrgId);
            subscribe(currentOrgId);
        }

        async function ensureSessionAssignmentForHr() {
            const currentAssign = latestAssignment(cachedRows, currentOrgId);
            const ended = latestSessionEnded(cachedRows, currentOrgId);
            const activeAssign = currentAssign && (!ended || new Date(currentAssign.assigned_at || 0).getTime() > new Date(ended.ended_at || 0).getTime());
            if (activeAssign) return activeAssign;

            if (assignInProgress) return null;
            assignInProgress = true;

            try {
                removeTyping(ui);
                if (ui.body.querySelector('.chat-empty')) ui.body.innerHTML = '';
                ui.body.insertAdjacentHTML('beforeend', renderSystemRow('Please wait for the next available support agent...'));
                ui.body.insertAdjacentHTML('beforeend', renderTypingRow('Support is typing...'));
                scrollToBottom(ui.body);

                await sleep(30000);

                const admins = await loadAdmins(supabaseClient);
                if (!admins.length) {
                    removeTyping(ui);
                    ui.body.insertAdjacentHTML('beforeend', renderSystemRow('No support agents available right now.'));
                    scrollToBottom(ui.body);
                    return null;
                }

                const picked = await pickLeastAssignedAdminToday({ supabaseClient, admins });
                const assignedAt = new Date().toISOString();
                const payload = {
                    type: 'assigned',
                    organization_id: currentOrgId,
                    agent_name: picked?.name || 'Support Agent',
                    agent_email: picked?.email || '',
                    assigned_at: assignedAt
                };

                await insertSessionEvent({
                    supabaseClient,
                    orgId: currentOrgId,
                    senderEmail: selfEmail,
                    senderRole: 'hr',
                    payload
                });

                cachedRows.push({ body: SESSION_PREFIX + JSON.stringify(payload), created_at: assignedAt });
                setSubtitle();

                removeTyping(ui);
                ui.body.insertAdjacentHTML('beforeend', renderSystemRow(`${payload.agent_name} has been assigned.`));
                ui.body.insertAdjacentHTML('beforeend', renderTypingRow('Support is typing...'));
                scrollToBottom(ui.body);

                await sleep(1200);
                removeTyping(ui);
                ui.body.insertAdjacentHTML('beforeend', `
                    <div class="chat-msg theirs">
                        <div class="chat-msg__meta">
                            <span class="chat-msg__who">Support</span>
                            <span class="chat-msg__time">${safeText(formatTime(new Date().toISOString()))}</span>
                        </div>
                        <div class="chat-msg__bubble">I am ${safeText(payload.agent_name)}, welcome.</div>
                    </div>
                `);
                scrollToBottom(ui.body);

                return payload;
            } catch (e) {
                removeTyping(ui);
                ui.body.insertAdjacentHTML('beforeend', renderSystemRow('Unable to assign an agent now. Please try again.'));
                scrollToBottom(ui.body);
                console.warn('Assignment error:', e);
                return null;
            } finally {
                assignInProgress = false;
            }
        }

        async function sendMessage() {
            const body = (ui.input.value || '').trim();
            if (!body || !currentOrgId) return;

            ui.send.disabled = true;
            ui.send.textContent = 'Sending...';
            try {
                if (mode === 'hr') {
                    const assigned = await ensureSessionAssignmentForHr();
                    if (!assigned) {
                        ui.send.disabled = false;
                        ui.send.textContent = 'Send';
                        return;
                    }
                }

                const { error } = await supabaseClient
                    .from('chat_messages')
                    .insert([{
                        organization_id: currentOrgId,
                        sender_email: selfEmail,
                        sender_role: mode === 'admin' ? 'admin' : 'hr',
                        body
                    }]);

                if (error) {
                    if (error.code === 'PGRST205') throw new Error('Chat table not found. Run setup SQL section 6.');
                    throw error;
                }

                ui.input.value = '';
                ui.input.focus();
            } catch (e) {
                console.warn('Chat send error:', e);
                ui.input.placeholder = e?.message || 'Message failed. Try again.';
                setTimeout(() => { ui.input.placeholder = 'Type a message...'; }, 2500);
            } finally {
                ui.send.disabled = false;
                ui.send.textContent = 'Send';
            }
        }

        async function endSession() {
            if (mode !== 'admin' || !currentOrgId) return;
            try {
                ui.endSession.disabled = true;
                const payload = {
                    type: 'ended',
                    organization_id: currentOrgId,
                    ended_by: selfEmail,
                    ended_at: new Date().toISOString()
                };
                await insertSessionEvent({
                    supabaseClient,
                    orgId: currentOrgId,
                    senderEmail: selfEmail,
                    senderRole: 'admin',
                    payload
                });
                cachedRows.push({ body: SESSION_PREFIX + JSON.stringify(payload), created_at: payload.ended_at });
                setSubtitle();
                if (ui.body.querySelector('.chat-empty')) ui.body.innerHTML = '';
                ui.body.insertAdjacentHTML('beforeend', renderSystemRow('Support session ended.'));
                scrollToBottom(ui.body);
            } catch (e) {
                console.warn('End session error:', e);
            } finally {
                ui.endSession.disabled = false;
            }
        }

        ui.send.addEventListener('click', sendMessage);
        ui.endSession?.addEventListener('click', endSession);
        ui.input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
            }
        });

        selfEmail = await getSessionEmail(supabaseClient);

        return { ui, setOrg, setOpen };
    }

    async function initForHr({ supabaseClient, organizationId, organizationName }) {
        if (!supabaseClient) return;

        const common = await initCommon({ supabaseClient, mode: 'hr' });

        let orgId = organizationId;
        let orgName = organizationName;

        if (!orgId) {
            try {
                const email = await getSessionEmail(supabaseClient);
                const { data, error } = await supabaseClient
                    .from('staff')
                    .select('organization_id')
                    .eq('email', email)
                    .eq('user_type', 'hr')
                    .maybeSingle();

                if (!error && data?.organization_id) orgId = data.organization_id;
            } catch {}
        }

        if (orgId && !orgName) {
            try {
                const { data, error } = await supabaseClient
                    .from('organizations')
                    .select('name')
                    .eq('id', orgId)
                    .maybeSingle();
                if (!error) orgName = data?.name || orgName;
            } catch {}
        }

        if (orgId) {
            await common.setOrg(orgId, orgName || '');
        } else {
            common.ui.body.innerHTML = '<div class="chat-empty">Chat not available (organization not found).</div>';
        }
    }

    async function initForAdmin({ supabaseClient }) {
        if (!supabaseClient) return;

        const common = await initCommon({ supabaseClient, mode: 'admin' });
        const select = common.ui.orgSelect;
        if (!select) return;

        select.innerHTML = '<option value="">Loading orgs...</option>';

        try {
            const { data, error } = await supabaseClient
                .from('organizations')
                .select('id, name')
                .order('id', { ascending: true });

            if (error) throw error;

            const orgs = data || [];
            if (!orgs.length) {
                select.innerHTML = '<option value="">No organizations</option>';
                common.ui.body.innerHTML = '<div class="chat-empty">No organizations found.</div>';
                return;
            }

            select.innerHTML = orgs.map(o => `<option value="${safeText(o.id)}">${safeText(o.name || `Org ${o.id}`)}</option>`).join('');
            select.value = String(orgs[0].id);
            await common.setOrg(orgs[0].id, orgs[0].name || '');

            select.addEventListener('change', async () => {
                const id = select.value ? Number(select.value) : null;
                const org = orgs.find(o => String(o.id) === String(id));
                if (!id || !org) return;
                await common.setOrg(org.id, org.name || '');
            });
        } catch (e) {
            console.warn('Admin chat org load error:', e);
            select.innerHTML = '<option value="">Chat unavailable</option>';
            common.ui.body.innerHTML = '<div class="chat-empty">Unable to load organizations.</div>';
        }
    }

    window.ChatWidget = {
        initForHr,
        initForAdmin
    };
})();
