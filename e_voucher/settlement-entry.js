(() => {
  const money = n => Number(n || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const cents = n => Math.round(Number(n) * 100);
  const draftKey = () => `ev-settlement-legs:${currentUser.uid}:${currentVoucher.id}`;
  let rows = [];
  const creditFor = v => v.settlementEntry?.credit || { ...(v.debitGL || v.glCode || {}), amount: v.amount };
  // The advance and its settlement have separate documents, histories and references.
  window.ensureSeparateSettlement = async (voucher, postingUpdate = null, externalTransaction = null) => {
    if (voucher.originalAdvanceId) return voucher.id;
    const originalRef = db.collection('vouchers').doc(voucher.id);
    const settlementRef = db.collection('vouchers').doc(voucher.id + '-SET');
    const saveSettlement = async tx => {
      const originalSnapshot = await tx.get(originalRef);
      const settlementSnapshot = await tx.get(settlementRef);
      if (!originalSnapshot.exists) throw Error('Original cash advance was not found.');
      const original = originalSnapshot.data();
      if (original.voucherType !== 'cash_advance') throw Error('Only cash advances can have a settlement.');
      if (!postingUpdate && original.initiatorId !== currentUser.uid) throw Error('Only the requester can submit this settlement.');
      if (!postingUpdate && !original.referenceNumber) throw Error('The original cash advance must be posted before settlement.');
      if (!settlementSnapshot.exists) {
        const year = new Date().getFullYear();
        const counterRef = db.collection('voucher_counters').doc(String(year));
        const counterSnapshot = await tx.get(counterRef);
        const nextNumber = (Number(counterSnapshot.data()?.lastNumber) || 0) + 1;
        const record = {};
        for (const key of ['amount','initiatorId','initiatorName','departmentId','departmentName','ccUsers','debitGL','glCode']) {
          if (original[key] !== undefined) record[key] = original[key];
        }
        Object.assign(record, {
          recordType: 'cash_advance_settlement', voucherType: 'cash_advance',
          voucherNumber: `EVS-${year}-${String(nextNumber).padStart(5, '0')}`,
          originalAdvanceId: voucher.id,
          originalAdvanceReference: postingUpdate?.referenceNumber || original.referenceNumber,
          originalAdvanceEntry: { debit: original.debitGL || original.glCode || {}, credit: postingUpdate?.creditGL || original.creditGL || {}, amount: original.amount, details: original.subject || '' },
          subject: 'Settlement: ' + (original.subject || voucher.id),
          status: 'pending_settlement', currentStep: 'settlement', settlementStatus: 'pending',
          settlementReview: true, toUser: original.initiatorId, toUserName: original.initiatorName || '',
          attachments: original.attachments || [],
          paymentAttachments: original.paymentAttachments || [],
          cashAdvanceDocumentsCopied: true,
          settlementAttachments: original.settlementAttachments || [],
          createdAt: firebase.firestore.FieldValue.serverTimestamp(), updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
          workflow: [{actor:currentUser.name || '',role:currentUser.role,action:'Settlement opened for posted advance ' + voucher.id,timestamp:new Date()}]
        });
        tx.set(counterRef, {year,lastNumber:nextNumber,updatedAt:firebase.firestore.FieldValue.serverTimestamp()}, {merge:true});
        tx.set(settlementRef, record);
      }
      tx.update(originalRef, {
        ...(postingUpdate || {}), status:'completed', currentStep:'completed',
        settlementReview:false, settlementStatus:'separate_record', settlementId:settlementRef.id
      });
    };
    if (externalTransaction) await saveSettlement(externalTransaction);
    else await db.runTransaction(saveSettlement);
    return settlementRef.id;
  };
  window.settlementEntryMarkup = v => {
    if (v.settlementId && !v.originalAdvanceId) return `<p style="margin:10px 0">Original cash advance posting completed. <button class="btn btn-secondary" onclick="openViewModal('${escapeHtml(v.settlementId)}')">View settlement</button></p>`;
    if (!v.settlementReview && !v.settlementEntry) return '';
    const credit = creditFor(v);
    const editable = currentUser.role === 'operations' && v.currentStep === 'operations' && v.settlementReview;
    if (!editable) {
      const original = v.originalAdvanceEntry || {debit:v.debitGL || v.glCode || {},credit:v.creditGL || {},amount:v.amount,details:v.subject || ''};
      const prepared = !!v.settlementEntry?.debits?.length;
      const entries = prepared
        ? [{...credit,details:original.details,side:'credit'},...v.settlementEntry.debits.map(r=>({...r,side:'debit'}))]
        : [{...original.debit,amount:original.amount,details:original.details,side:'debit'},{...original.credit,amount:original.amount,details:original.details,side:'credit'}];
      const total = side => entries.filter(r=>r.side===side).reduce((sum,r)=>sum+Number(r.amount || 0),0);
      return `<section class="settlement-ledger"><header><h3>${prepared ? 'Settlement entry' : 'Cash advance entry'}</h3><span>${prepared ? 'Settlement posting' : 'Original posting'} reference: <strong>${escapeHtml((prepared ? v.settlementReferenceNumber : v.originalAdvanceReference || v.referenceNumber) || 'Awaiting posting')}</strong></span></header>${!prepared ? '<p>The original posted entry is shown below. Operations will prepare the settlement allocation after submission.</p>' : ''}<div class="settlement-ledger-scroll"><table><thead><tr><th>GL code</th><th>GL name</th><th>Details</th><th>Debit</th><th>Credit</th></tr></thead><tbody>${entries.map(r=>`<tr><td>${escapeHtml(r.code || 'Not recorded')}</td><td>${escapeHtml(r.name || 'Not recorded')}</td><td>${escapeHtml(r.details || '')}</td><td class="ledger-debit">${money(r.side==='debit' ? r.amount : 0)}</td><td class="ledger-credit">${money(r.side==='credit' ? r.amount : 0)}</td></tr>`).join('')}</tbody><tfoot><tr><th colspan="3">Total</th><th class="ledger-debit">${money(total('debit'))}</th><th class="ledger-credit">${money(total('credit'))}</th></tr></tfoot></table></div></section>`;
    }
    rows = (v.settlementEntry?.debits || [{ code: '', amount: '', details: v.subject || '' }]).map(r => ({ ...r }));
    if (editable) {
      try { const draft = JSON.parse(sessionStorage.getItem(draftKey())); if (Array.isArray(draft) && draft.length) rows = draft; } catch (_) {}
    }
    return `<section class="settlement-editor"><header class="settlement-editor-header"><div><span class="settlement-eyebrow">CASH ADVANCE SETTLEMENT</span><h3>Allocate the debit entries</h3><p>Add one or more debit legs to balance the original advance.</p></div><span class="settlement-ref">Original posting reference<strong>${escapeHtml(v.originalAdvanceReference || v.referenceNumber || 'Not recorded')}</strong></span></header><div class="settlement-credit-summary"><span class="settlement-side-badge">CR</span><div class="settlement-credit-account"><small>Original advance account</small><strong>${escapeHtml(credit.code || 'GL missing')} &middot; ${escapeHtml(credit.name || 'Account name unavailable')}</strong></div><div class="settlement-credit-value"><small>Credit amount</small><strong>${money(credit.amount)}</strong></div></div><div class="settlement-debit-heading"><h4>Debit allocation</h4><span>All debit amounts must equal the credit</span></div><div id="settlementDebitRows"></div><button type="button" class="settlement-add-leg" onclick="addSettlementDebit()"><span aria-hidden="true">+</span> Add debit leg</button><div id="settlementBalance" class="settlement-balance" role="status" aria-live="polite"></div></section>`;
  };
  window.renderSettlementDebits = () => {
    const container = document.getElementById('settlementDebitRows');
    if (!container) return;
    container.innerHTML = rows.map((r,i) => `<div class="settlement-debit-leg"><div class="settlement-leg-number"><span>DR</span><strong>${String(i+1).padStart(2,'0')}</strong></div><div class="settlement-leg-fields"><label class="settlement-gl-field">Debit GL account<select onchange="updateSettlementDebit(${i},'code',this.value)"><option value="">Select GL code and name</option>${glCache.map(g => `<option value="${escapeHtml(String(g.code))}" ${String(g.code) === String(r.code) ? 'selected' : ''}>${escapeHtml(String(g.code))} - ${escapeHtml(g.name || '')}</option>`).join('')}</select></label><label class="settlement-amount-field">Debit amount<input inputmode="decimal" placeholder="0.00" value="${escapeHtml(r.amount === '' ? '' : money(r.amount))}" oninput="formatMoneyWhileTyping(this);updateSettlementDebit(${i},'amount',this.value)" onblur="formatMoneyInput(this)"></label><label class="settlement-detail-field">Details / narration<input placeholder="Describe this debit entry" value="${escapeHtml(r.details || '')}" oninput="updateSettlementDebit(${i},'details',this.value)"></label></div><button type="button" class="settlement-remove-leg" title="Remove debit leg" aria-label="Remove debit leg ${i+1}" onclick="removeSettlementDebit(${i})" ${rows.length === 1 ? 'disabled' : ''}>&times;</button></div>`).join('');
    updateBalance();
  };
  function updateBalance() {
    const target = document.getElementById('settlementBalance');
    if (!target) return;
    const total = rows.reduce((sum,r)=>sum+cents(r.amount || 0),0);
    const difference = cents(creditFor(currentVoucher).amount)-total;
    target.classList.toggle('is-balanced', difference === 0);
    target.innerHTML = `<div><small>Total debit</small><strong class="debit-total">${money(total/100)}</strong></div><div><small>Total credit</small><strong class="credit-total">${money(creditFor(currentVoucher).amount)}</strong></div><div class="settlement-difference"><small>${difference === 0 ? 'Balanced' : 'Difference to allocate'}</small><strong>${money(difference/100)}</strong></div>`;
  }
  function persist() { sessionStorage.setItem(draftKey(),JSON.stringify(rows)); updateBalance(); }
  window.updateSettlementDebit = (i,field,value) => { rows[i][field] = field === 'amount' ? parseMoneyValue(value) : value; persist(); };
  window.addSettlementDebit = () => { rows.push({code:'',amount:'',details:''}); persist(); renderSettlementDebits(); };
  window.removeSettlementDebit = i => { if(rows.length>1){ rows.splice(i,1);persist();renderSettlementDebits(); } };
  window.collectSettlementEntry = () => {
    const credit = creditFor(currentVoucher);
    if (!credit.code || !Number.isFinite(Number(credit.amount)) || cents(credit.amount)<=0) throw Error('The original advance must have a debit GL and a positive amount before settlement.');
    const debits = rows.map(r => {
      const gl = glCache.find(g => String(g.code) === String(r.code));
      if(!gl) throw Error('Select a valid GL account for every debit leg.');
      if(!Number.isFinite(Number(r.amount)) || cents(r.amount)<=0) throw Error('Every debit amount must be greater than zero.');
      return {code:String(gl.code),name:gl.name || '',amount:cents(r.amount)/100,details:String(r.details || '').trim()};
    });
    if (!debits.length || debits.reduce((sum,r)=>sum+cents(r.amount),0)!==cents(credit.amount)) throw Error('Total debit must equal the credit amount before submission.');
    return {credit:{code:String(credit.code),name:credit.name || '',amount:cents(credit.amount)/100},debits};
  };
})();
