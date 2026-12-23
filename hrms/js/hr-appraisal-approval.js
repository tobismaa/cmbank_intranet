(() => {
    window.requestHrApprovalComment = (initialValue = '') => new Promise(resolve => {
        const dialog = document.createElement('dialog');
        dialog.setAttribute('aria-labelledby', 'hrApprovalCommentTitle');
        dialog.style.cssText = 'width:min(480px,calc(100vw - 32px));box-sizing:border-box;border:1px solid #dce8df;border-radius:16px;padding:24px;color:#183d2b;background:#fff;';
        dialog.innerHTML = `<form method="dialog">
            <h2 id="hrApprovalCommentTitle" style="margin:0 0 12px;">Approve Appraisal</h2>
            <p>Review your comment before approving and finalizing this appraisal.</p>
            <label for="hrApprovalComment">HR comment (optional)</label>
            <textarea id="hrApprovalComment" rows="4" maxlength="5000" class="form-control" style="display:block;width:100%;box-sizing:border-box;margin:8px 0 20px;" placeholder="Add your approval comment..."></textarea>
            <div style="display:flex;flex-wrap:wrap;justify-content:flex-end;gap:10px;">
                <button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
                <button type="submit" class="btn btn-primary">Approve Appraisal</button>
            </div>
        </form>`;
        const field = dialog.querySelector('textarea');
        field.value = initialValue || '';
        let result = null;
        dialog.querySelector('form').addEventListener('submit', event => {
            event.preventDefault();
            result = field.value.trim();
            dialog.close();
        });
        dialog.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
        dialog.addEventListener('close', () => { dialog.remove(); resolve(result); }, {once:true});
        document.body.append(dialog);
        dialog.showModal();
        field.focus();
    });
})();
