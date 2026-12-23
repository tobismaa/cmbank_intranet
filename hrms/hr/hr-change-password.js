(function () {
    const actions = document.querySelector('.quick-actions-row');
    if (!actions || actions.querySelector('[data-change-password-action]')) return;

    const action = document.createElement('a');
    action.href = '#';
    action.dataset.changePasswordAction = 'true';
    action.style.background = 'linear-gradient(135deg, #315f4b, #214536)';
    action.style.setProperty('background', 'linear-gradient(135deg, #315f4b, #214536)', 'important');
    action.innerHTML = '<span class="quick-symbol" aria-hidden="true">&#128274;</span><span>Change Password<small>Update your login password</small></span>';
    action.addEventListener('click', (event) => {
        event.preventDefault();
        openChangePasswordModal();
    });
    actions.appendChild(action);

    async function ensureSupabaseClient() {
        if (window.supabaseClient) return window.supabaseClient;
        if (window.supabaseReady) {
            try {
                await window.supabaseReady;
            } catch {}
        }
        return window.supabaseClient || null;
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
                if (window.staffToast) window.staffToast('Your login password has been changed successfully.', 'success');
                else alert('Your login password has been changed successfully.');
            } catch (error) {
                console.warn('HR password update warning:', error);
                message.textContent = /recent login|credential.*old|requires-recent-login/i.test(String(error?.message || ''))
                    ? 'For security, log out, sign in again, and retry immediately.'
                    : (error?.message || 'Unable to change your password.');
                button.disabled = false;
                button.textContent = 'Update Password';
            }
        });
    }
})();
