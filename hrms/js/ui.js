// js/ui.js
// Small UI helpers shared across pages (no dependencies).

(function () {
    if (window.uiModalSpinner) return;

    function ensureStyles() {
        if (document.getElementById('uiModalSpinnerStyles')) return;
        const style = document.createElement('style');
        style.id = 'uiModalSpinnerStyles';
        style.textContent = `
            .ui-modal-spinner-overlay{
                position:absolute; inset:0;
                display:none;
                align-items:center; justify-content:center;
                background: rgba(255,255,255,0.78);
                backdrop-filter: blur(2px);
                border-radius: inherit;
                z-index: 20;
            }
            .ui-modal-spinner-overlay.visible{ display:flex; }
            .ui-modal-spinner{
                display:flex; align-items:center; gap:12px;
                padding:12px 14px;
                border-radius: 12px;
                background: #ffffff;
                border: 1px solid rgba(15,23,42,0.12);
                box-shadow: 0 12px 30px rgba(0,0,0,0.12);
                color: #0f172a;
                font-weight: 700;
            }
            .ui-modal-spinner .ring{
                width:18px; height:18px;
                border-radius:50%;
                border: 3px solid rgba(22,163,74,0.20);
                border-top-color: rgba(22,163,74,1);
                animation: uiSpin 0.8s linear infinite;
            }
            @keyframes uiSpin { to { transform: rotate(360deg); } }

            .ui-page-spinner{
                --ui-theme-primary: var(--org-primary, var(--primary, #0f5c3b));
                --ui-theme-primary-dark: var(--org-primary-dark, var(--primary-dark, #0a462c));
                --ui-theme-accent: var(--org-accent, var(--primary-light, #16a34a));
                --ui-theme-gold: #f4b942;
                position: fixed;
                top: 0;
                right: 0;
                bottom: 0;
                left: 0;
                width: 100vw;
                height: 100vh;
                height: 100dvh;
                display: none;
                align-items: center;
                justify-content: center;
                background: rgba(255, 255, 255, 0.58);
                backdrop-filter: blur(10px) saturate(1.02);
                z-index: 2147483000;
                color: #10251c;
                text-align: center;
                padding: 20px;
                margin: 0;
                overflow: hidden;
                transform: none !important;
                box-sizing: border-box;
                isolation: isolate;
            }
            .ui-page-spinner::before{
                content:'';
                position:absolute;
                inset:0;
                background: transparent;
                transform:translateX(-32%);
                animation:none;
                pointer-events:none;
                z-index:0;
            }
            .ui-page-spinner.visible{ display:flex; }
            .ui-page-spinner-card{
                width:min(92vw, 240px);
                display:flex;
                flex-direction:column;
                align-items:center;
                gap:7px;
                padding:16px 18px 14px;
                border:1px solid rgba(255,255,255,0.86);
                border-radius:8px;
                background: #ffffff;
                box-shadow:
                    0 28px 76px rgba(3, 18, 12, 0.34),
                    0 0 0 1px color-mix(in srgb, var(--ui-theme-primary) 12%, transparent),
                    inset 0 1px 0 rgba(255,255,255,0.98);
                position:relative;
                z-index:1;
                overflow:hidden;
                animation:uiPageCardIn .32s cubic-bezier(.2,.85,.25,1) both;
            }
            .ui-page-spinner-card::before{
                content:'';
                position:absolute;
                inset:0 0 auto;
                height:4px;
                background:var(--ui-theme-accent);
            }
            .ui-page-spinner-brand{
                color:var(--ui-theme-primary);
                font-size:10px;
                font-weight:900;
                letter-spacing:.16em;
                line-height:1;
                text-transform:uppercase;
            }
            .ui-page-spinner-visual{
                position:relative;
                width:38px;
                height:38px;
                display:grid;
                place-items:center;
                margin-bottom:0;
            }
            .ui-page-spinner-visual::before{
                content:'';
                position:absolute;
                inset:0;
                border-radius:50%;
                background:transparent;
                border:4px solid var(--ui-theme-accent);
                border-right-color:transparent;
                animation:uiPageSpin 1.05s linear infinite;
            }
            .ui-page-spinner-visual::after{
                content:'';
                position:absolute;
                inset:7px;
                border-radius:50%;
                border:1px solid color-mix(in srgb, var(--ui-theme-primary) 14%, transparent);
                box-shadow:inset 0 0 24px rgba(15,92,59,0.08);
            }
            .ui-page-spinner-orbit{
                position:absolute;
                inset:0;
                border-radius:50%;
                border:0;
                animation:uiPageSpinReverse 2.15s linear infinite;
            }
            .ui-page-spinner-orbit.primary::before{
                content:'';
                position:absolute;
                top:2px;
                left:50%;
                width:5px;
                height:5px;
                border-radius:50%;
                background:var(--ui-theme-gold);
                box-shadow:0 0 0 3px rgba(244,185,66,0.13), 0 0 9px rgba(244,185,66,0.58);
                transform:translateX(-50%);
            }
            .ui-page-spinner-orbit.secondary{
                display:none;
            }
            .ui-page-spinner-core{
                position:relative;
                z-index:2;
                width:22px;
                height:22px;
                display:grid;
                place-items:center;
                border:2px solid #ffffff;
                border-radius:7px;
                background:var(--ui-theme-primary);
                box-shadow:
                    0 14px 28px color-mix(in srgb, var(--ui-theme-primary) 28%, transparent),
                    inset 0 1px 0 rgba(255,255,255,0.22);
                color:#ffffff;
                font-size:8px;
                font-weight:900;
                letter-spacing:0;
                animation:uiPageBreathe 1.7s ease-in-out infinite;
            }
            .ui-page-spinner .msg{
                color:#193c2d;
                font-size:11px;
                font-weight:800;
                letter-spacing:0;
                line-height:1.35;
                max-width:310px;
            }
            .ui-page-spinner-bar{
                width:100%;
                height:3px;
                margin-top:5px;
                overflow:hidden;
                border-radius:999px;
                background:#e4eee8;
                box-shadow:inset 0 1px 2px rgba(8,24,18,0.08);
            }
            .ui-page-spinner-bar span{
                display:block;
                width:42%;
                height:100%;
                border-radius:inherit;
                background:var(--ui-theme-accent);
                box-shadow:0 0 18px color-mix(in srgb, var(--ui-theme-accent) 40%, transparent);
                animation:uiPageProgress 1.15s cubic-bezier(.55,0,.2,1) infinite;
            }
            .ui-page-spinner-bar span::after{
                content:'';
                display:block;
                width:45%;
                height:100%;
                margin-left:auto;
                background:transparent;
            }
            .ui-page-spinner-caption{
                color:#6b7f75;
                font-size:11px;
                font-weight:700;
                letter-spacing:.04em;
                text-transform:uppercase;
            }
            @keyframes uiPageSpin { to { transform:rotate(360deg); } }
            @keyframes uiPageSpinReverse { to { transform:rotate(-360deg); } }
            @keyframes uiPageBreathe {
                0%,100% { transform:scale(1); }
                50% { transform:scale(1.045); }
            }
            @keyframes uiPageProgress {
                0% { transform:translateX(-112%); }
                55% { transform:translateX(88%); }
                100% { transform:translateX(238%); }
            }
            @keyframes uiPageCardIn {
                from { opacity:0; transform:translateY(14px) scale(.97); }
                to { opacity:1; transform:translateY(0) scale(1); }
            }
            @keyframes uiPageSweep {
                0%,35% { transform:translateX(-34%); opacity:0; }
                55% { opacity:1; }
                85%,100% { transform:translateX(34%); opacity:0; }
            }
            @media (prefers-reduced-motion: reduce){
                .ui-page-spinner::before,
                .ui-page-spinner-visual::before,
                .ui-page-spinner-orbit,
                .ui-page-spinner-core,
                .ui-page-spinner-bar span{
                    animation-duration:2.4s;
                }
            }
            @media (max-width:480px){
                .ui-page-spinner-visual{
                    width:36px;
                    height:36px;
                }
                .ui-page-spinner-core{
                    width:21px;
                    height:21px;
                    border-radius:7px;
                    font-size:8px;
                }
            }

            .ui-btn-spinner{
                display:inline-flex;
                align-items:center;
                gap: 10px;
                justify-content:center;
            }
            .ui-btn-spinner .ring{
                width: 14px;
                height: 14px;
                border-radius: 50%;
                border: 3px solid rgba(22,163,74,0.28);
                border-top-color: rgba(22,163,74,1);
                animation: uiSpin 0.8s linear infinite;
            }
        `;
        document.head.appendChild(style);
    }

    function ensureMobileInputZoomStyles() {
        if (document.getElementById('uiMobileInputZoomStyles')) return;
        const style = document.createElement('style');
        style.id = 'uiMobileInputZoomStyles';
        style.textContent = `
            @media (max-width: 768px) {
                input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
                select,
                textarea,
                .form-control,
                .search-input,
                .filter-select,
                .chat-input,
                .chat-org-select,
                .ai-assistant-input,
                .ai-assistant-history {
                    font-size: 16px !important;
                }
            }
        `;
        document.head.appendChild(style);
    }

    function getModalContent(modalEl) {
        if (!modalEl) return null;
        return modalEl.querySelector('.modal-content') || modalEl;
    }

    function ensureOverlay(modalEl) {
        ensureStyles();
        const content = getModalContent(modalEl);
        if (!content) return null;

        // Needs positioning context
        const pos = window.getComputedStyle(content).position;
        if (pos === 'static' || !pos) content.style.position = 'relative';

        let overlay = content.querySelector(':scope > .ui-modal-spinner-overlay');
        if (overlay) return overlay;

        overlay = document.createElement('div');
        overlay.className = 'ui-modal-spinner-overlay';
        overlay.innerHTML = `
            <div class="ui-modal-spinner" role="status" aria-live="polite">
                <div class="ring" aria-hidden="true"></div>
                <div class="text">Please wait...</div>
            </div>
        `;
        content.appendChild(overlay);
        return overlay;
    }

    window.uiModalSpinner = {
        show(modalOrId, message = 'Please wait...') {
            const modalEl = typeof modalOrId === 'string' ? document.getElementById(modalOrId) : modalOrId;
            const overlay = ensureOverlay(modalEl);
            if (!overlay) return;
            overlay.querySelector('.text').textContent = String(message || 'Please wait...');
            overlay.classList.add('visible');
        },
        hide(modalOrId) {
            const modalEl = typeof modalOrId === 'string' ? document.getElementById(modalOrId) : modalOrId;
            const content = getModalContent(modalEl);
            const overlay = content ? content.querySelector(':scope > .ui-modal-spinner-overlay') : null;
            overlay?.classList.remove('visible');
        }
    };

    function ensurePageSpinner() {
        ensureStyles();
        let el = document.getElementById('uiPageSpinner');
        if (el) return el;
        el = document.createElement('div');
        el.id = 'uiPageSpinner';
        el.className = 'ui-page-spinner';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        el.innerHTML = `
            <div class="ui-page-spinner-card">
                <div class="ui-page-spinner-brand">CMBank HRIS</div>
                <div class="ui-page-spinner-visual" aria-hidden="true">
                    <span class="ui-page-spinner-orbit primary"></span>
                    <span class="ui-page-spinner-orbit secondary"></span>
                    <span class="ui-page-spinner-core">HR</span>
                </div>
                <div class="msg">Please wait...</div>
                <div class="ui-page-spinner-bar" aria-hidden="true"><span></span></div>
                <div class="ui-page-spinner-caption">Preparing workspace</div>
            </div>
        `;
        // Keep the page veil outside the zoomed body so it covers the viewport.
        document.documentElement.appendChild(el);
        return el;
    }

    let pageSpinnerSafetyTimer = null;

    window.uiPageSpinner = {
        show(message = 'Please wait...') {
            const el = ensurePageSpinner();
            el.querySelector('.msg').textContent = String(message || 'Please wait...');
            el.classList.add('visible');
            clearTimeout(pageSpinnerSafetyTimer);
            pageSpinnerSafetyTimer = setTimeout(() => {
                el.classList.remove('visible');
                pageSpinnerSafetyTimer = null;
            }, 30000);
        },
        hide() {
            const el = document.getElementById('uiPageSpinner');
            el?.classList.remove('visible');
            clearTimeout(pageSpinnerSafetyTimer);
            pageSpinnerSafetyTimer = null;
            try { sessionStorage.removeItem('hrhub:page-loading'); } catch {}
        }
    };

    try {
        if (sessionStorage.getItem('hrhub:page-loading') === '1') {
            const resumeSpinner = () => window.uiPageSpinner.show('Loading records...');
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', resumeSpinner, { once: true });
            } else {
                resumeSpinner();
            }
        }
    } catch {}

    window.uiBusyButton = {
        start(buttonEl, message = 'Processing...') {
            if (!buttonEl) return;
            ensureStyles();
            if (!buttonEl.dataset.uiOrigHtml) buttonEl.dataset.uiOrigHtml = buttonEl.innerHTML;
            buttonEl.disabled = true;
            buttonEl.innerHTML = `<span class="ui-btn-spinner"><span class="ring" aria-hidden="true"></span><span>${String(message || 'Processing...')}</span></span>`;
        },
        stop(buttonEl) {
            if (!buttonEl) return;
            const orig = buttonEl.dataset.uiOrigHtml;
            if (orig) buttonEl.innerHTML = orig;
            buttonEl.disabled = false;
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', ensureMobileInputZoomStyles, { once: true });
    } else {
        ensureMobileInputZoomStyles();
    }
})();
