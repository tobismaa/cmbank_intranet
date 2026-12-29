(function () {
    if (window.HRNotify) return;
    let notificationsUnavailable = false;
    let emailjsLoadPromise = null;

    const EMAILJS_CDN = 'https://cdn.jsdelivr.net/npm/@emailjs/browser@4/dist/email.min.js';
    const EMAILJS_STORAGE_KEY = 'hr_emailjs_config_v1';

    function toBool(value) {
        if (typeof value === 'boolean') return value;
        const normalized = String(value || '').trim().toLowerCase();
        return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on';
    }

    function readEmailJsConfig() {
        let stored = {};
        try {
            const raw = localStorage.getItem(EMAILJS_STORAGE_KEY);
            if (raw) stored = JSON.parse(raw) || {};
        } catch {}

        const inline = window.HR_EMAILJS_CONFIG || {};
        const merged = { ...stored, ...inline };
        return {
            enabled: toBool(merged.enabled),
            publicKey: String(merged.publicKey || '').trim(),
            serviceId: String(merged.serviceId || '').trim(),
            templateId: String(merged.templateId || '').trim(),
            templateIds: (merged.templateIds && typeof merged.templateIds === 'object') ? merged.templateIds : {},
            appName: String(merged.appName || 'HR').trim(),
            fromName: String(merged.fromName || 'HR Notifications').trim()
        };
    }

    function getTemplateIdForKey(config, templateKey) {
        const perEvent = config?.templateIds && config.templateIds[templateKey];
        return String(perEvent || config?.templateId || '').trim();
    }

    function getAppLink() {
        return 'https://app.cmbankrsa.com/';
    }

    async function ensureEmailJsLoaded(publicKey) {
        if (window.emailjs && typeof window.emailjs.send === 'function') {
            if (typeof window.emailjs.init === 'function' && publicKey) {
                try { window.emailjs.init({ publicKey }); } catch {}
            }
            return true;
        }

        if (!emailjsLoadPromise) {
            emailjsLoadPromise = new Promise((resolve) => {
                const existing = document.querySelector('script[data-emailjs-sdk="1"]');
                if (existing) {
                    existing.addEventListener('load', () => resolve(true), { once: true });
                    existing.addEventListener('error', () => resolve(false), { once: true });
                    return;
                }

                const script = document.createElement('script');
                script.src = EMAILJS_CDN;
                script.async = true;
                script.dataset.emailjsSdk = '1';
                script.onload = () => resolve(true);
                script.onerror = () => resolve(false);
                document.head.appendChild(script);
            });
        }

        const loaded = await emailjsLoadPromise;
        if (!loaded || !window.emailjs || typeof window.emailjs.send !== 'function') return false;
        if (typeof window.emailjs.init === 'function' && publicKey) {
            try { window.emailjs.init({ publicKey }); } catch {}
        }
        return true;
    }

    function buildEmailParams({ toEmail, templateKey, payload = {}, title, message, organizationId, recipientRole, config }) {
        return {
            to_email: String(toEmail || '').trim().toLowerCase(),
            subject: String(title || 'Notification'),
            message: String(message || ''),
            template_key: String(templateKey || ''),
            recipient_role: String(recipientRole || 'staff'),
            organization_id: organizationId ?? '',
            cycle_label: payload?.cycle_label || '',
            staff_name: payload?.staff_name || '',
            leave_type: payload?.leave_type || '',
            start_date: payload?.start_date || '',
            end_date: payload?.end_date || '',
            login_email: payload?.login_email || payload?.email || '',
            temporary_password: payload?.temporary_password || '',
            app_name: config?.appName || 'HR',
            from_name: config?.fromName || 'HR Notifications',
            action_url: getAppLink(payload?.action_url)
        };
    }

    async function invokeEmailJsDelivery({ recipients = [], templateKey, payload = {}, organizationId, recipientRole = 'staff' }) {
        const config = readEmailJsConfig();
        if (!config.enabled) return { ok: false, skipped: true, provider: 'emailjs' };
        if (!config.publicKey || !config.serviceId) {
            console.warn('EmailJS skipped: missing publicKey or serviceId.');
            return { ok: false, skipped: true, provider: 'emailjs' };
        }

        const templateId = getTemplateIdForKey(config, templateKey);
        if (!templateId) {
            console.warn(`EmailJS skipped: no templateId mapped for template "${templateKey}".`);
            return { ok: false, skipped: true, provider: 'emailjs' };
        }

        const loaded = await ensureEmailJsLoaded(config.publicKey);
        if (!loaded) {
            console.warn('EmailJS SDK failed to load; skipping email delivery.');
            return { ok: false, skipped: true, provider: 'emailjs' };
        }

        const tpl = defaultTemplates[templateKey] || { title: 'Notification', message: () => 'You have a new notification.' };
        const title = tpl.title;
        const message = typeof tpl.message === 'function' ? tpl.message(payload) : String(tpl.message || '');
        const emails = Array.from(new Set((recipients || []).map(v => String(v || '').trim().toLowerCase()).filter(Boolean)));
        if (!emails.length) return { ok: false, skipped: true, provider: 'emailjs' };

        const results = await Promise.allSettled(
            emails.map((toEmail) => {
                const templateParams = buildEmailParams({
                    toEmail,
                    templateKey,
                    payload,
                    title,
                    message,
                    organizationId,
                    recipientRole,
                    config
                });
                return window.emailjs.send(config.serviceId, templateId, templateParams, { publicKey: config.publicKey });
            })
        );

        const failedRecipients = [];
        results.forEach((r, idx) => {
            if (r.status === 'rejected') failedRecipients.push(emails[idx]);
        });

        if (failedRecipients.length) {
            console.warn(`EmailJS delivery partially failed (${failedRecipients.length}/${results.length}).`);
            return { ok: false, provider: 'emailjs', partial: true, failedRecipients };
        }
        return { ok: true, provider: 'emailjs' };
    }

    function ensureToastContainer() {
        let el = document.getElementById('hrNotifyToastContainer');
        if (el) return el;
        const style = document.createElement('style');
        style.textContent = `
            .hr-notify-toast-container{
                position:fixed; top:18px; right:18px; z-index:10050 !important;
                display:grid; gap:10px; width:min(92vw, 360px);
                pointer-events:none;
            }
            .hr-notify-toast{
                display:grid; grid-template-columns:8px 1fr auto;
                background:#fff; border:1px solid rgba(15,23,42,.08);
                border-radius:14px; box-shadow:0 18px 40px rgba(0,0,0,.12);
                overflow:hidden;
                pointer-events:auto;
            }
            .hr-notify-toast .bar{ background:#16a34a; }
            .hr-notify-toast .body{ padding:12px 14px; }
            .hr-notify-toast .title{ font-weight:800; color:#0f172a; margin:0 0 4px 0; font-size:14px; }
            .hr-notify-toast .msg{ color:#475569; margin:0; font-size:13px; line-height:1.4; }
            .hr-notify-toast .close{
                border:none; background:transparent; color:#64748b; cursor:pointer;
                width:38px; font-size:18px;
            }
        `;
        document.head.appendChild(style);

        el = document.createElement('div');
        el.id = 'hrNotifyToastContainer';
        el.className = 'hr-notify-toast-container';
        document.body.appendChild(el);
        return el;
    }

    function toast(title, message, type = 'info') {
        if (window.staffToast) {
            window.staffToast(message, type, title);
            return;
        }
        const container = ensureToastContainer();
        const node = document.createElement('div');
        node.className = 'hr-notify-toast';
        node.innerHTML = `
            <div class="bar"></div>
            <div class="body">
                <p class="title"></p>
                <p class="msg"></p>
            </div>
            <button class="close" type="button" aria-label="Close">×</button>
        `;
        node.querySelector('.title').textContent = String(title || 'Notification');
        node.querySelector('.msg').textContent = String(message || '');
        node.querySelector('.close').addEventListener('click', () => node.remove());
        container.appendChild(node);
        setTimeout(() => { try { node.remove(); } catch {} }, 6500);
    }

    const defaultTemplates = {
        appraisal_cycle_started: {
            title: 'New Appraisal Cycle',
            message: ({ cycle_label, action_url, submission_deadline }) => `HR has opened the appraisal cycle${cycle_label ? ` for ${cycle_label}` : ''}. Please log in to check your appraisal and complete your self-assessment if assigned.${submission_deadline ? ` Appraisal closes on ${submission_deadline} at 11:59 pm WAT.` : ''}${action_url ? ` Log in: ${action_url}` : ''}`
        },
        appraisal_submitted_to_supervisor: {
            title: 'New Appraisal Submission',
            message: ({ staff_name }) => `${staff_name || 'A staff member'} submitted an appraisal for your review.`
        },
        appraisal_sent_to_hr: {
            title: 'Appraisal Awaiting HR',
            message: ({ staff_name }) => `${staff_name || 'A staff member'} appraisal has been reviewed by the supervisor and is awaiting HR finalization.`
        },
        appraisal_pending_staff_final: {
            title: 'Appraisal Awaiting Your Final Comments',
            message: ({ supervisor_name }) => `${supervisor_name || 'Your supervisor'} has submitted their review. Please add your final comments and submit to HR.`
        },
        appraisal_returned_to_staff: {
            title: 'Appraisal Returned for Revision',
            message: ({ supervisor_name }) => `${supervisor_name || 'Your supervisor'} returned your appraisal. Please revise your self-assessment and resubmit.`
        },
        appraisal_finalized: {
            title: 'Appraisal Finalized',
            message: ({ cycle_label }) => `Your appraisal${cycle_label ? ` for ${cycle_label}` : ''} has been finalized by HR.`
        },
        leave_submitted_to_supervisor: {
            title: 'New Leave Request',
            message: ({ staff_name, leave_type }) => `${staff_name || 'A staff member'} submitted a ${leave_type || 'leave'} request for your approval.`
        },
        leave_relieving_officer_notice: {
            title: 'Relieving Officer Notice',
            message: ({ staff_name, leave_type, start_date, end_date }) => `${staff_name || 'A staff member'} selected you as relieving officer for ${leave_type || 'leave'} from ${start_date || ''} to ${end_date || ''}.`
        },
        leave_sent_to_hr: {
            title: 'Leave Awaiting HR',
            message: ({ staff_name, leave_type }) => `${staff_name || 'A staff member'} ${leave_type || 'leave'} request has been approved by the supervisor and awaits HR approval.`
        },
        leave_approved: {
            title: 'Staff Leave Notification',
            message: ({ staff_name, leave_type, leave_days, start_date, end_date, action_url }) => `This is to notify you that ${staff_name || 'A staff member'}'s ${leave_days ? `${leave_days}-day ` : ''}${String(leave_type || 'leave').toLowerCase()} leave is active from ${start_date || ''} to ${end_date || ''}.${action_url ? ` View leave details: ${action_url}` : ''}`
        },
        staff_welcome: {
            title: 'Your HR login details',
            message: ({ login_email, temporary_password }) => `Your HR account is ready. Sign in with ${login_email || 'your email'} and temporary password ${temporary_password || '[provided in your email]'}. Change it immediately after signing in.`
        },
        leave_rejected: {
            title: 'Leave Rejected',
            message: ({ leave_type }) => `Your ${leave_type || 'leave'} request has been rejected.`
        }
    };

    async function insertMany(supabaseClient, rows) {
        if (notificationsUnavailable || !rows.length) return { data: [], error: null };
        return await supabaseClient.from('notifications').insert(rows);
    }

    function buildRow({ organizationId, recipientEmail, recipientRole = 'staff', templateKey, payload = {} }) {
        const tpl = defaultTemplates[templateKey] || { title: 'Notification', message: () => 'You have a new notification.' };
        return {
            organization_id: organizationId || null,
            recipient_email: String(recipientEmail || '').trim().toLowerCase(),
            recipient_role: recipientRole,
            template_key: templateKey,
            title: tpl.title,
            message: typeof tpl.message === 'function' ? tpl.message(payload) : String(tpl.message || ''),
            payload
        };
    }

    async function invokeEmailDelivery({ supabaseClient, recipients = [], templateKey, payload = {}, organizationId, recipientRole = 'staff' }) {
        payload = { ...payload, action_url: getAppLink(payload.action_url) };
        const uniqueRecipients = Array.from(new Set(
            (recipients || [])
                .map(email => String(email || '').trim().toLowerCase())
                .filter(Boolean)
        ));
        if (!uniqueRecipients.length) return { ok: false, skipped: true };

        // Email delivery is handled directly by the Firebase callable, which sends through Resend.
        if (window.firebaseClient?.rpc) {
            const firebaseResult = await window.firebaseClient.rpc('sendNotificationEmail', {
                recipients: uniqueRecipients,
                templateKey,
                payload,
                organizationId,
                recipientRole
            });
            if (!firebaseResult?.error) return firebaseResult?.data || { ok: true };
            console.warn('Firebase notification email warning:', firebaseResult.error);
            return { ok: false, error: firebaseResult.error };
        }

        const error = new Error('Firebase Resend email delivery is unavailable.');
        console.warn('Notification email warning:', error);
        return { ok: false, error };
    }

    async function send(opts = {}) {
        const client = opts.supabaseClient || window.supabaseClient;
        if (!client || !opts.recipientEmail) return;
        const row = buildRow(opts);
        const { error } = await insertMany(client, [row]);
        if (error) {
            if (error.code === 'PGRST205' || /notifications/i.test(error.message || '')) notificationsUnavailable = true;
            if (error.code !== 'PGRST205') console.warn('Notification send warning:', error);
        }

        if (opts.sendEmail) {
            await invokeEmailDelivery({
                supabaseClient: client,
                recipients: [opts.recipientEmail],
                templateKey: opts.templateKey,
                payload: opts.payload,
                organizationId: opts.organizationId,
                recipientRole: opts.recipientRole
            });
        }
    }

    async function sendBulk({ supabaseClient, recipients = [], organizationId, templateKey, payload = {}, recipientRole = 'staff', sendEmail = false }) {
        const client = supabaseClient || window.supabaseClient;
        const rows = (recipients || [])
            .map(email => String(email || '').trim().toLowerCase())
            .filter(Boolean)
            .map(email => buildRow({ organizationId, recipientEmail: email, recipientRole, templateKey, payload }));
        if (!client || !rows.length) return;
        const { error } = await insertMany(client, rows);
        if (error) {
            if (error.code === 'PGRST205' || /notifications/i.test(error.message || '')) notificationsUnavailable = true;
            if (error.code !== 'PGRST205') console.warn('Notification bulk send warning:', error);
        }

        if (sendEmail) {
            return await invokeEmailDelivery({
                supabaseClient: client,
                recipients,
                templateKey,
                payload,
                organizationId,
                recipientRole
            });
        }
    }

    async function resolveRecipientsByStaffIds({ supabaseClient, staffIds = [] }) {
        const client = supabaseClient || window.supabaseClient;
        if (!client || !staffIds.length) return [];
        const { data, error } = await client.from('staff').select('email').in('id', staffIds);
        if (error) {
            console.warn('Notification recipient lookup warning:', error);
            return [];
        }
        return (data || []).map(row => row.email).filter(Boolean);
    }

    async function resolveRecipientsByOrgRole({ supabaseClient, organizationId, role }) {
        const client = supabaseClient || window.supabaseClient;
        if (!client || !organizationId) return [];
        if (role === 'hr') {
            const { data, error } = await client.from('staff').select('email').eq('organization_id', organizationId).eq('user_type', 'hr');
            if (error) {
                console.warn('Notification org-role lookup warning:', error);
                return [];
            }
            return (data || []).map(row => row.email).filter(Boolean);
        }
        return [];
    }

    async function fetchUnread({ supabaseClient, email, organizationId }) {
        const client = supabaseClient || window.supabaseClient;
        if (notificationsUnavailable) return [];
        if (!client || !email) return [];
        const query = client
            .from('notifications')
            .select('id, title, message, created_at')
            .eq('recipient_email', String(email).trim().toLowerCase())
            .eq('is_read', false)
            .order('created_at', { ascending: true })
            .limit(12);
        const { data, error } = organizationId
            ? await query.eq('organization_id', organizationId)
            : await query;
        if (error) {
            if (error.code === 'PGRST205' || /notifications/i.test(error.message || '')) notificationsUnavailable = true;
            if (error.code !== 'PGRST205') console.warn('Notification fetch warning:', error);
            return [];
        }
        return data || [];
    }

    async function markRead({ supabaseClient, ids = [] }) {
        const client = supabaseClient || window.supabaseClient;
        if (notificationsUnavailable) return;
        if (!client || !ids.length) return;
        const { error } = await client.from('notifications').update({ is_read: true, read_at: new Date().toISOString() }).in('id', ids);
        if (error) {
            if (error.code === 'PGRST205' || /notifications/i.test(error.message || '')) notificationsUnavailable = true;
            if (error.code !== 'PGRST205') console.warn('Notification mark-read warning:', error);
        }
    }

    async function bootstrap({ supabaseClient, email, organizationId }) {
        const unread = await fetchUnread({ supabaseClient, email, organizationId });
        if (!unread.length) return;
        unread.forEach(item => toast(item.title, item.message, 'info'));
        await markRead({ supabaseClient, ids: unread.map(item => item.id) });
    }

    function setEmailJsConfig(config = {}) {
        try {
            const current = readEmailJsConfig();
            const next = { ...current, ...config };
            localStorage.setItem(EMAILJS_STORAGE_KEY, JSON.stringify(next));
        } catch (e) {
            console.warn('Unable to persist EmailJS config:', e);
        }
    }

    function getEmailJsConfig() {
        return readEmailJsConfig();
    }

    window.HRNotify = {
        getAppLink,
        send,
        sendBulk,
        sendEmailBulk: invokeEmailDelivery,
        resolveRecipientsByStaffIds,
        resolveRecipientsByOrgRole,
        bootstrap,
        setEmailJsConfig,
        getEmailJsConfig
    };
})();
