(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CashAdvanceBatches = api;
})(typeof window === 'object' ? window : globalThis, function () {
  const MAX_ITEMS = 20;
  const batchIdOf = record => record.voucherType === 'expense' ? record.expenseBatchId : record.cashAdvanceBatchId;
  const batchLabel = type => type === 'expense' ? 'direct expense' : 'cash advance';
  function validateItems(items) {
    if (!Array.isArray(items) || items.length < 2 || items.length > MAX_ITEMS) throw Error('Add between 2 and 20 requests.');
    return items.map((item, index) => {
      const amount = Number(String(item.amount).replace(/,/g, ''));
      const subject = String(item.subject || '').trim();
      if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) > Number.MAX_SAFE_INTEGER) throw Error(`Request ${index + 1}: enter a valid amount greater than zero.`);
      if (Math.round(amount * 100) < 1 || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) throw Error(`Request ${index + 1}: amounts can have at most two decimal places.`);
      if (!subject || subject.length > 300) throw Error(`Request ${index + 1}: enter a subject of up to 300 characters.`);
      return { amount: Math.round(amount * 100) / 100, subject, mail: String(item.mail || '').trim() };
    });
  }
  function canApprove(record, role) {
    return ['fincon', 'iad', 'coo'].includes(role) && ['cash_advance', 'expense'].includes(record.voucherType)
      && !!batchIdOf(record) && record.currentStep === role
      && ({fincon:['pending_fincon'],iad:['pending_iad','pending_icu'],coo:['pending_coo']})[role]?.includes(record.status)
      && !record.settlementReview && !record.originalAdvanceId && !record.returnToStep
      && !!record.debitGL?.code;
  }
  function approvalUpdate(record, user, fieldValue, comment = '') {
    if (!canApprove(record, user.role)) throw Error('This request is no longer awaiting your approval, needs a GL entry, or requires individual review.');
    const next = {fincon:'iad',iad:'coo',coo:'posting'}[user.role];
    return {
      status:`pending_${next}`, currentStep:next,
      ...(next === 'posting' ? {treasuryStatus:'awaiting_requester',paymentStatus:'awaiting_forward'} : {}),
      workflow:fieldValue.arrayUnion({actor:user.name,role:user.role,action:next === 'posting' ? 'Approved by COO and released to Operations for posting' : 'Approved',notes:comment ? `Batch approval: ${comment}` : `Approved in ${batchLabel(record.voucherType)} batch`,timestamp:new Date()}),
      updatedAt:fieldValue.serverTimestamp()
    };
  }
  async function createBatch(context, rawItems, attachments = []) {
    const items = validateItems(rawItems), {db, user, fieldValue} = context;
    const type = context.voucherType || 'cash_advance';
    if (!['cash_advance','expense'].includes(type)) throw Error('Unsupported voucher batch type.');
    if (user.role !== 'initiator') throw Error('Only requesters can submit a voucher batch. Operations must capture accounts on each entry.');
    const refs = items.map(() => db.collection('vouchers').doc());
    const batchId = refs[0].id, year = new Date().getFullYear();
    const counter = db.collection('voucher_counters').doc(String(year));
    await db.runTransaction(async tx => {
      const snap = await tx.get(counter), first = (Number(snap.data()?.lastNumber) || 0) + 1;
      tx.set(counter,{year,lastNumber:first + items.length - 1,updatedAt:fieldValue.serverTimestamp()},{merge:true});
      items.forEach((item,index) => tx.set(refs[index],{
        ...item, voucherType:type, voucherNumber:`EVS-${year}-${String(first + index).padStart(5,'0')}`,
        ...(type === 'expense' ? {expenseBatchId:batchId,expenseBatchSize:items.length,expenseBatchIndex:index + 1} : {cashAdvanceBatchId:batchId,cashAdvanceBatchSize:items.length,cashAdvanceBatchIndex:index + 1}),
        initiatorId:user.uid,initiatorName:user.name,departmentId:user.departmentId || '',departmentName:user.departmentName || 'Unassigned',
        toUser:'operations_queue',toUserName:'Operations queue',ccUsers:[],attachments:attachments[index] || [],
        status:'pending_operations',currentStep:'operations',
        workflow:[{actor:user.name,role:user.role,action:'Created',notes:`Submitted in ${batchLabel(type)} batch (${index + 1}/${items.length}). ${item.mail}`,timestamp:new Date()}],
        createdAt:fieldValue.serverTimestamp(),updatedAt:fieldValue.serverTimestamp()
      }));
    });
    return {batchId,ids:refs.map(ref => ref.id)};
  }
  async function approveBatch(context, batchId, ids, comment = '') {
    const {db,user,fieldValue} = context;
    if (!ids.length || ids.length > MAX_ITEMS || new Set(ids).size !== ids.length) throw Error('Choose pending requests to approve.');
    await db.runTransaction(async tx => {
      const refs = ids.map(id => db.collection('vouchers').doc(id));
      const snapshots = await Promise.all(refs.map(ref => tx.get(ref)));
      const updates = snapshots.map(snapshot => {
        const record = snapshot.data();
        if (!snapshot.exists || batchIdOf(record) !== batchId) throw Error('A request has changed. Refresh the batch before approving.');
        return approvalUpdate(record,user,fieldValue,comment);
      });
      refs.forEach((ref,index) => tx.update(ref,updates[index]));
    });
    return ids.length;
  }
  function canForwardToTreasury(record, user) {
    const cooApproved = (record.workflow || []).some(entry=>entry.role === 'coo' && /^Approved(?:$|\s)/i.test(entry.action || ''));
    return user.role === 'initiator' && record.initiatorId === user.uid
      && ['cash_advance','expense'].includes(record.voucherType) && !!batchIdOf(record)
      && record.currentStep === 'posting' && record.status === 'pending_posting'
      && !record.settlementReview && !record.originalAdvanceId && !record.returnToStep
      && record.paymentStatus !== 'paid' && record.treasuryStatus !== 'pending'
      && (record.treasuryStatus === 'awaiting_requester' || cooApproved);
  }
  async function forwardPaymentGroup(context, batchId, ids, details) {
    const {db,user,fieldValue} = context;
    if (!ids.length || ids.length > MAX_ITEMS || new Set(ids).size !== ids.length) throw Error('Select the requests to send to Treasury.');
    const beneficiary = String(details.beneficiary || '').trim(), bankName = String(details.bankName || '').trim(), accountNumber = String(details.accountNumber || '').trim();
    if (!beneficiary || !bankName || !/^\d{6,20}$/.test(accountNumber)) throw Error('Enter the beneficiary, bank name and a valid account number (6–20 digits).');
    const paymentGroupId = db.collection('vouchers').doc().id;
    await db.runTransaction(async tx=>{
      const refs = ids.map(id=>db.collection('vouchers').doc(id));
      const snapshots = await Promise.all(refs.map(ref=>tx.get(ref)));
      const records = snapshots.map(snap=>{
        const record = snap.data();
        if (!snap.exists || batchIdOf(record) !== batchId || !canForwardToTreasury(record,user)) throw Error('A selected request is no longer available for forwarding. Refresh the batch and try again.');
        if (!Number.isFinite(Number(record.amount)) || Number(record.amount) <= 0) throw Error('A selected request has an invalid amount.');
        return record;
      });
      const total = Math.round(records.reduce((sum,record)=>sum+Number(record.amount),0)*100)/100;
      records.forEach((record,index)=>tx.update(refs[index],{
        status:'pending_posting',currentStep:'posting',treasuryStatus:'pending',paymentStatus:'pending',
        treasuryPaymentGroupId:paymentGroupId,treasuryPaymentGroupSize:ids.length,treasuryPaymentGroupTotal:total,
        treasuryInstructions:{beneficiary,bankName,accountNumber,amount:Number(record.amount),narration:record.subject || '',submittedBy:user.name,submittedById:user.uid,submittedAt:new Date(),paymentGroupId},
        treasuryRejectionReason:fieldValue.delete(),
        workflow:fieldValue.arrayUnion({actor:user.name,role:user.role,action:'Forwarded to Treasury for payment',notes:`Payment group ${paymentGroupId}: ${ids.length} request(s), total NGN ${total.toFixed(2)}.`,timestamp:new Date()}),
        updatedAt:fieldValue.serverTimestamp()
      }));
    });
    return {paymentGroupId,count:ids.length};
  }
  const escape = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function dialog(title) {
    document.getElementById('cashAdvanceBatchDialog')?.remove();
    const el = document.createElement('dialog');
    el.id = 'cashAdvanceBatchDialog';
    el.setAttribute('aria-labelledby','cashAdvanceBatchTitle');
    el.innerHTML = `<div class="cash-batch-head"><h2 id="cashAdvanceBatchTitle">${title}</h2><button type="button" data-batch-close aria-label="Close">&times;</button></div><div class="cash-batch-body"></div><div class="cash-batch-footer"></div>`;
    document.body.appendChild(el);
    el.querySelector('[data-batch-close]').onclick = () => el.close();
    el.addEventListener('close',()=>el.remove());
    el.showModal();
    return el;
  }
  function openComposer(context, initial = {}) {
    if (context.user.role !== 'initiator') return context.alert('Only requesters can submit a voucher batch.');
    const type = context.voucherType || 'cash_advance', label = batchLabel(type);
    const el = dialog(type === 'expense' ? 'Multiple direct expenses' : 'Multiple cash advances'), body = el.querySelector('.cash-batch-body'), footer = el.querySelector('.cash-batch-footer');
    body.innerHTML = '<p>Submit up to 20 requests together. Each request gets its own voucher number, approval decision and GL entry.</p><div data-batch-items></div><button type="button" class="btn btn-secondary" data-add-request>+ Add request</button><p data-batch-error role="alert"></p>';
    let next = 0;
    function add(item = {}) {
      if (body.querySelectorAll('[data-request]').length >= MAX_ITEMS) return;
      const row = document.createElement('section'), id = ++next;
      row.dataset.request = '';
      row.className = 'cash-batch-request';
      row.innerHTML = `<div class="cash-batch-row-head"><h3>Cash advance</h3><button type="button" class="btn btn-secondary" data-remove>Remove</button></div><div class="cash-batch-fields"><label for="batchSubject${id}">Subject<input id="batchSubject${id}" data-subject maxlength="300" value="${escape(item.subject || '')}" required></label><label for="batchAmount${id}">Amount (NGN)<input id="batchAmount${id}" data-amount type="number" min="0.01" step="0.01" value="${escape(item.amount || '')}" required></label></div><label for="batchMail${id}">Instructions (optional)<textarea id="batchMail${id}" data-mail rows="2">${escape(item.mail || '')}</textarea></label><label for="batchFiles${id}">Supporting documents<input id="batchFiles${id}" data-files type="file" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"></label>`;
      row.querySelector('[data-remove]').onclick = () => {row.remove();renumber();};
      body.querySelector('[data-batch-items]').appendChild(row);
      renumber();
    }
    function renumber() {
      body.querySelectorAll('[data-request]').forEach((row,index)=>row.querySelector('h3').textContent=`${type === 'expense' ? 'Direct expense' : 'Cash advance'} ${index + 1}`);
      body.querySelector('[data-add-request]').disabled = body.querySelectorAll('[data-request]').length >= MAX_ITEMS;
    }
    body.querySelector('[data-add-request]').onclick = () => add();
    footer.innerHTML = '<button type="button" class="btn btn-secondary" data-cancel>Cancel</button><button type="button" class="btn btn-primary" data-submit>Submit all requests</button>';
    footer.querySelector('[data-cancel]').onclick = () => el.close();
    add(initial);add();
    let submitting = false;
    el.addEventListener('cancel', event => { if (submitting) event.preventDefault(); });
    footer.querySelector('[data-submit]').onclick = async () => {
      if (submitting) return;
      const error = body.querySelector('[data-batch-error]');error.textContent = '';
      try {
        const rows = [...body.querySelectorAll('[data-request]')];
        const items = validateItems(rows.map(row=>({subject:row.querySelector('[data-subject]').value,amount:row.querySelector('[data-amount]').value,mail:row.querySelector('[data-mail]').value})));
        submitting = true;
        el.querySelectorAll('button,input,textarea').forEach(n=>n.disabled=true);
        // Upload before the transaction; all voucher records are committed together.
        const attachments = [];
        for (const row of rows) attachments.push(await context.uploadFiles([...row.querySelector('[data-files]').files]));
        await createBatch(context,items,attachments);
        el.close();context.refresh();context.alert(`${items.length} ${label} requests submitted. Operations will raise a separate GL entry for each.`);
      } catch (e) {
        error.textContent = e.message;
      } finally {
        submitting = false;
        if (el.isConnected) {el.querySelectorAll('button,input,textarea').forEach(n=>n.disabled=false);renumber();}
      }
    };
  }
  async function openReview(context,batchId) {
    const type = context.voucherType || 'cash_advance', label = batchLabel(type);
    const el = dialog(type === 'expense' ? 'Direct expense batch' : 'Cash advance batch'), body = el.querySelector('.cash-batch-body'), footer = el.querySelector('.cash-batch-footer');
    body.textContent = 'Loading requests...';
    let forwarding = false;
    el.addEventListener('cancel',event=>{if(forwarding)event.preventDefault();});
    async function render() {
      const snap = await context.db.collection('vouchers').where(type === 'expense' ? 'expenseBatchId' : 'cashAdvanceBatchId','==',batchId).get();
      let records = snap.docs.map(doc=>({id:doc.id,...doc.data()})).filter(record=>record.voucherType === type);
      // Match the existing voucher role access; requesters only see their own records.
      if (context.user.role === 'initiator') records = records.filter(v=>v.initiatorId === context.user.uid);
      if (!['initiator','operations','fincon','iad','coo','treasury','admin'].includes(context.user.role)) records=[];
      if (!records.length) throw Error('No accessible requests found in this batch.');
      records.sort((a,b)=>(a.expenseBatchIndex || a.cashAdvanceBatchIndex)-(b.expenseBatchIndex || b.cashAdvanceBatchIndex));
      const eligible = records.filter(record=>canApprove(record,context.user.role));
      const forwardable = records.filter(record=>canForwardToTreasury(record,context.user));
      body.innerHTML = `<p>${records.length} separate ${label} requests. Approve all pending requests at your stage, or open a request to review it individually. Operations captures a separate GL entry for each.</p><div class="cash-batch-table-wrap"><table><thead><tr><th>Voucher / subject</th><th>Amount (NGN)</th><th>Status</th><th>Action</th></tr></thead><tbody>${records.map(v=>`<tr><td><strong>${escape(v.voucherNumber || v.id)}</strong><br>${escape(v.subject)}</td><td>${Number(v.amount).toLocaleString('en-NG',{minimumFractionDigits:2})}</td><td>${escape(String(v.status).replace(/_/g,' '))}</td><td><button type="button" class="btn btn-secondary" data-view="${escape(v.id)}">${eligible.some(item=>item.id===v.id)?'Review individually':'View request'}</button></td></tr>`).join('')}</tbody></table></div><p>${eligible.length} pending request(s) eligible for your approval.</p><label for="batchApprovalComment">Approval comment (optional)<textarea id="batchApprovalComment" rows="2"></textarea></label><p data-batch-error role="alert"></p>`;
      body.querySelectorAll('[data-view]').forEach(btn=>btn.onclick=()=>{el.close();context.view(btn.dataset.view);});
      body.querySelectorAll('tbody tr').forEach((row,index)=>{
        const record=records[index];
        if (record.treasuryPaymentGroupId) {
          const note=document.createElement('small');note.className='cash-batch-group-note';
          note.textContent=`Payment group ${record.treasuryPaymentGroupId} · ${record.treasuryInstructions?.bankName || ''} ${record.treasuryInstructions?.accountNumber || ''} · ${record.treasuryPaymentGroupSize} request(s), total NGN ${Number(record.treasuryPaymentGroupTotal).toLocaleString('en-NG',{minimumFractionDigits:2})}`;
          row.firstElementChild.appendChild(note);
        }
      });
      if (context.user.role === 'initiator') {
        body.querySelector('p').textContent = 'Select all approved requests for one bank account, or select a smaller group and send the remaining requests to another account. Each voucher keeps its own amount and posting record.';
        body.querySelector('label[for="batchApprovalComment"]').remove();
        body.querySelector('.cash-batch-table-wrap').nextElementSibling.textContent=`${forwardable.length} approved request(s) ready to send to Treasury.`;
        if (forwardable.length) {
          const head = document.createElement('th');
          head.innerHTML = '<input type="checkbox" data-select-all checked aria-label="Select all requests ready for payment">';
          body.querySelector('thead tr').prepend(head);
          body.querySelectorAll('tbody tr').forEach((row,index)=>{
            const cell = document.createElement('td'), record = records[index];
            if (forwardable.some(item=>item.id===record.id)) cell.innerHTML = `<input type="checkbox" data-payment-request="${escape(record.id)}" checked aria-label="Select ${escape(record.voucherNumber || record.subject || record.id)}">`;
            row.prepend(cell);
          });
          const payment = document.createElement('section');payment.className='cash-batch-payment';
          payment.innerHTML = '<h3>Payment account for selected requests</h3><p data-payment-summary></p><div class="cash-batch-fields"><label for="groupBeneficiary">Beneficiary / Payee<input id="groupBeneficiary" autocomplete="off" maxlength="200"></label><label for="groupBank">Bank name<input id="groupBank" autocomplete="off" maxlength="100"></label></div><label for="groupAccount">Account number<input id="groupAccount" inputmode="numeric" maxlength="20" autocomplete="off"></label><small>The approved amount and narration remain separate on each voucher.</small>';
          body.querySelector('[data-batch-error]').before(payment);
        }
      }
      footer.innerHTML = `<button type="button" class="btn btn-secondary" data-close>Close</button>${eligible.length?'<button type="button" class="btn btn-success" data-approve>Approve all pending</button>':''}`;
      footer.querySelector('[data-close]').onclick=()=>el.close();
      if (forwardable.length) {
        const forward = document.createElement('button');forward.type='button';forward.className='btn btn-primary';forward.dataset.forward='';forward.textContent='Send selected to Treasury';footer.appendChild(forward);
        const selections = ()=>[...body.querySelectorAll('[data-payment-request]:checked')].map(input=>input.dataset.paymentRequest);
        const updateSelection = ()=>{
          const selected = new Set(selections()), total = forwardable.filter(v=>selected.has(v.id)).reduce((sum,v)=>sum+Number(v.amount),0);
          body.querySelector('[data-payment-summary]').textContent=`${selected.size} selected · Total NGN ${total.toLocaleString('en-NG',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
          forward.disabled=!selected.size;
          const all = body.querySelector('[data-select-all]');all.checked=selected.size===forwardable.length;all.indeterminate=selected.size>0&&selected.size<forwardable.length;
        };
        body.querySelector('[data-select-all]').onchange=event=>{body.querySelectorAll('[data-payment-request]').forEach(input=>input.checked=event.target.checked);updateSelection();};
        body.querySelectorAll('[data-payment-request]').forEach(input=>input.onchange=updateSelection);
        updateSelection();
        forward.onclick=async()=>{
          if (forwarding) return;
          const ids = selections(), details={beneficiary:body.querySelector('#groupBeneficiary').value,bankName:body.querySelector('#groupBank').value,accountNumber:body.querySelector('#groupAccount').value};
          let refreshed=false;
          forwarding=true;el.querySelectorAll('button,input').forEach(input=>input.disabled=true);
          try {
            const result=await forwardPaymentGroup(context,batchId,ids,details);
            context.refresh();await render();
            refreshed=true;
            body.querySelector('[data-batch-error]').textContent='';
            context.alert(`${result.count} request(s) sent to Treasury using the selected account. You can send any remaining requests as another group.`);
          } catch(e) {body.querySelector('[data-batch-error]').textContent=e.message;}
          finally {forwarding=false;el.querySelectorAll('button,input').forEach(input=>input.disabled=false);if(!refreshed && el.querySelector('[data-forward]'))updateSelection();}
        };
      }
      const approve = footer.querySelector('[data-approve]');
      if (approve) approve.onclick=async()=>{
        if (approve.disabled) return;
        approve.disabled=true;
        try {
          if (!await context.confirm(`Approve ${eligible.length} ${label} requests totalling NGN ${eligible.reduce((sum,v)=>sum+Number(v.amount),0).toLocaleString('en-NG')}? Each request will move to its next workflow stage.`)) {approve.disabled=false;return;}
          await approveBatch(context,batchId,eligible.map(v=>v.id),body.querySelector('#batchApprovalComment').value.trim());
          context.refresh();await render();
        } catch(e) {body.querySelector('[data-batch-error]').textContent=e.message;approve.disabled=false;}
      };
    }
    try {await render();} catch(e) {body.textContent=e.message;}
  }
  return {validateItems,canApprove,approvalUpdate,createBatch,approveBatch,canForwardToTreasury,forwardPaymentGroup,openComposer,openReview};
});
