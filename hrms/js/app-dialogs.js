(function () {
    let resolver = null;
    let lastFocus = null;
    const nativeAlert = window.alert ? window.alert.bind(window) : null;

    function ensureStyles() {
        if (document.getElementById('appDialogStyles')) return;
        const style = document.createElement('style');
        style.id = 'appDialogStyles';
        style.textContent = `
            .app-dialog {
                position: fixed;
                inset: 0;
                /* HR workspace modals use z-index:10000. Confirmation dialogs
                   must always sit above the modal that opened them. */
                z-index: 20000;
                display: none;
                align-items: center;
                justify-content: center;
                padding: 18px;
                background: rgba(15, 23, 42, 0.48);
                backdrop-filter: blur(6px);
            }
            .app-dialog.is-open { display: flex; }
            .app-dialog__panel {
                width: min(92vw, 420px);
                overflow: hidden;
                border: 1px solid #dce7f5;
                border-radius: 16px;
                background: #ffffff;
                box-shadow: 0 28px 72px rgba(15, 23, 42, 0.30);
                transform: translateY(8px) scale(0.98);
                opacity: 0;
                animation: appDialogIn 160ms ease forwards;
            }
            @keyframes appDialogIn {
                to { transform: translateY(0) scale(1); opacity: 1; }
            }
            .app-dialog__head {
                display: flex;
                gap: 12px;
                align-items: center;
                padding: 16px 18px;
                border-bottom: 1px solid #e3ecf8;
                background: linear-gradient(135deg, #f8fbff, #eef5ff);
            }
            .app-dialog__icon {
                display: grid;
                place-items: center;
                flex: 0 0 auto;
                width: 36px;
                height: 36px;
                border-radius: 12px;
                background: #eef5ff;
                color: var(--org-primary, #16a34a);
                font-size: 18px;
                font-weight: 900;
            }
            .app-dialog__title {
                margin: 0;
                color: #14532d;
                font-size: 16px;
                font-weight: 900;
                line-height: 1.2;
            }
            .app-dialog__body {
                padding: 16px 18px 8px;
            }
            .app-dialog__message {
                margin: 0;
                color: #52647a;
                font-size: 13px;
                line-height: 1.5;
                white-space: pre-wrap;
            }
            .app-dialog__details {
                display: none;
                margin-top: 12px;
                padding: 10px 12px;
                border: 1px solid #e3ecf8;
                border-radius: 10px;
                background: #f8fbff;
                color: #52647a;
                font-size: 11px;
                line-height: 1.45;
                white-space: pre-wrap;
            }
            .app-dialog__actions {
                display: flex;
                justify-content: flex-end;
                gap: 10px;
                padding: 12px 18px 18px;
            }
            .app-dialog__btn {
                min-width: 88px;
                min-height: 38px;
                padding: 8px 14px;
                border: 1px solid #dbe7f6;
                border-radius: 10px;
                background: #ffffff;
                color: #16a34a;
                cursor: pointer;
                font: inherit;
                font-size: 12px;
                font-weight: 850;
                transition: transform 160ms ease, box-shadow 160ms ease, background 160ms ease;
            }
            .app-dialog__btn:hover {
                transform: translateY(-1px);
                box-shadow: 0 12px 24px rgba(22, 42, 90, 0.14);
            }
            .app-dialog__btn.primary {
                border-color: transparent;
                background: linear-gradient(135deg, var(--org-primary, #16a34a), var(--org-secondary, #15803d));
                color: #ffffff;
            }
            .app-dialog__btn.danger {
                border-color: transparent;
                background: linear-gradient(135deg, #dc2626, #f43f5e);
                color: #ffffff;
            }
            .app-dialog[data-tone="success"] .app-dialog__icon {
                background: #ecfdf3;
                color: #16803a;
            }
            .app-dialog[data-tone="danger"] .app-dialog__icon,
            .app-dialog[data-tone="error"] .app-dialog__icon {
                background: #fff1f2;
                color: #dc2626;
            }
            .app-dialog[data-tone="warning"] .app-dialog__icon {
                background: #fff7ed;
                color: #c2410c;
            }
            /* Keep dismissal controls legible under page and organization themes. */
            #appDialog .app-dialog__close {
                display: inline-grid !important;
                place-items: center;
                flex: 0 0 36px;
                width: 36px;
                height: 36px;
                margin-left: auto;
                padding: 0;
                border: 1px solid #cbd8c5 !important;
                border-radius: 8px;
                background: #f1f5e9 !important;
                color: #263e31 !important;
                font-size: 24px;
                line-height: 1;
                cursor: pointer;
                opacity: 1 !important;
                visibility: visible !important;
            }
            #appDialog #appDialogOk {
                display: inline-flex !important;
                align-items: center;
                justify-content: center;
                background: #275f43 !important;
                color: #ffffff !important;
                border: 1px solid #19452f !important;
                opacity: 1 !important;
                visibility: visible !important;
            }
            #appDialog #appDialogOk.danger { background: #b42318 !important; border-color: #912018 !important; }
            #appDialog button:focus-visible { outline: 3px solid #8ca769; outline-offset: 3px; }
            .app-dialog__spinner {
                width: 15px; height: 15px; margin-right: 8px;
                border: 2px solid currentColor; border-right-color: transparent;
                border-radius: 50%; animation: app-dialog-spin .8s linear infinite;
            }
            @keyframes app-dialog-spin { to { transform: rotate(360deg); } }
            @media (max-width: 520px) {
                .app-dialog { align-items: flex-start; padding-top: 72px; }
                .app-dialog__panel { width: min(94vw, 420px); }
                .app-dialog__actions { flex-direction: column-reverse; }
                .app-dialog__btn { width: 100%; }
            }
        `;
        document.head.appendChild(style);
    }

    function ensureDialog() {
        ensureStyles();
        let dialog = document.getElementById('appDialog');
        if (dialog) return dialog;

        dialog = document.createElement('div');
        dialog.id = 'appDialog';
        dialog.className = 'app-dialog';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-labelledby', 'appDialogTitle');
        dialog.setAttribute('aria-describedby', 'appDialogMessage');
        dialog.innerHTML = `
            <div class="app-dialog__panel">
                <div class="app-dialog__head">
                    <div class="app-dialog__icon" id="appDialogIcon">?</div>
                    <h2 class="app-dialog__title" id="appDialogTitle">Confirm</h2>
                    <button type="button" class="app-dialog__close" id="appDialogClose" aria-label="Close dialog">&times;</button>
                </div>
                <div class="app-dialog__body">
                    <p class="app-dialog__message" id="appDialogMessage"></p>
                    <div class="app-dialog__details" id="appDialogDetails"></div>
                </div>
                <div class="app-dialog__actions">
                    <button type="button" class="app-dialog__btn" id="appDialogCancel">Cancel</button>
                    <button type="button" class="app-dialog__btn primary" id="appDialogOk">Continue</button>
                </div>
            </div>
        `;
        document.body.appendChild(dialog);

        dialog.querySelector('#appDialogClose').addEventListener('click', () => close(false));
        dialog.querySelector('#appDialogCancel').addEventListener('click', () => close(false));
        dialog.querySelector('#appDialogOk').addEventListener('click', async () => {
            if (dialog.dataset.busy === 'true') return;
            if (!dialog.confirmAction) { close(true); return; }
            const buttons = [...dialog.querySelectorAll('button')];
            const ok = dialog.querySelector('#appDialogOk');
            const label = ok.textContent;
            dialog.dataset.busy = 'true';
            ok.setAttribute('aria-busy', 'true');
            buttons.forEach(button => { button.disabled = true; });
            ok.innerHTML = '<span class="app-dialog__spinner" aria-hidden="true"></span> Sending...';
            let completed = false;
            try {
                await dialog.confirmAction();
                completed = true;
            } catch (error) {
                const details = dialog.querySelector('#appDialogDetails');
                details.textContent = error?.message || 'The action failed. Please try again.';
                details.style.display = 'block';
                details.setAttribute('role', 'alert');
            } finally {
                dialog.dataset.busy = 'false';
                ok.removeAttribute('aria-busy');
                ok.textContent = label;
                buttons.forEach(button => { button.disabled = false; });
            }
            if (completed) close(true);
        });
        dialog.addEventListener('click', (event) => {
            if (event.target === dialog) event.stopPropagation();
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && dialog.classList.contains('is-open')) close(false);
        });
        return dialog;
    }

    function close(value) {
        const dialog = document.getElementById('appDialog');
        if (dialog?.dataset.busy === 'true') return;
        if (dialog) dialog.classList.remove('is-open');
        if (resolver) {
            const resolve = resolver;
            resolver = null;
            resolve(value);
        }
        if (lastFocus && typeof lastFocus.focus === 'function') {
            setTimeout(() => lastFocus.focus(), 0);
        }
    }

    function open(options = {}) {
        const dialog = ensureDialog();
        if (dialog.dataset.busy === 'true') return Promise.resolve(false);
        if (resolver) close(false);
        dialog.confirmAction = typeof options.onConfirm === 'function' ? options.onConfirm : null;

        const {
            title = 'Confirm',
            message = '',
            details = '',
            okText = 'Continue',
            cancelText = 'Cancel',
            tone = 'primary',
            mode = 'confirm'
        } = options;

        lastFocus = document.activeElement;
        dialog.dataset.tone = tone;
        dialog.querySelector('#appDialogTitle').textContent = title;
        dialog.querySelector('#appDialogMessage').textContent = message;
        dialog.querySelector('#appDialogIcon').textContent = tone === 'danger' || tone === 'error' ? '!' : (tone === 'success' ? '✓' : '?');

        const detailsEl = dialog.querySelector('#appDialogDetails');
        detailsEl.removeAttribute('role');
        detailsEl.textContent = details || '';
        detailsEl.style.display = details ? 'block' : 'none';

        const cancelBtn = dialog.querySelector('#appDialogCancel');
        const okBtn = dialog.querySelector('#appDialogOk');
        cancelBtn.textContent = cancelText;
        okBtn.textContent = okText;
        okBtn.className = `app-dialog__btn ${tone === 'danger' || tone === 'error' ? 'danger' : 'primary'}`;
        cancelBtn.style.display = mode === 'alert' ? 'none' : '';

        dialog.classList.add('is-open');
        setTimeout(() => okBtn.focus(), 0);

        return new Promise((resolve) => {
            resolver = resolve;
        });
    }

    window.AppDialog = {
        confirm(message, options = {}) {
            return open({ message, ...options, mode: 'confirm' });
        },
        alert(message, options = {}) {
            return open({ title: 'Notice', okText: 'OK', ...options, message, mode: 'alert' });
        },
        success(message, options = {}) {
            return open({ title: 'Success', okText: 'OK', tone: 'success', ...options, message, mode: 'alert' });
        },
        error(message, options = {}) {
            return open({ title: 'Error', okText: 'OK', tone: 'error', ...options, message, mode: 'alert' });
        }
    };

    window.alert = function themedAlert(message) {
        if (!document.body || !window.AppDialog) {
            if (nativeAlert) nativeAlert(message);
            return;
        }

        const text = String(message ?? '');
        const isError = /\berror\b|failed|unable|invalid|required|missing|could not/i.test(text);
        const isSuccess = /success|saved|created|updated|deleted|approved|sent|submitted|cleared/i.test(text);

        if (isError) {
            window.AppDialog.error(text, { title: 'Request Failed' });
            return;
        }
        if (isSuccess) {
            window.AppDialog.success(text);
            return;
        }
        window.AppDialog.alert(text);
    };
})();
