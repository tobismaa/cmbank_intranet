(() => {
  let db;
  const ready=(async()=>{
    await window.firebaseReady;
    // Some mobile browsers can retain an older firebase-client.js in cache.
    // Get Firestore from the active Firebase app as a reliable fallback.
    db=window.firebaseDb || window.firebase?.app?.().firestore?.();
    if(!db)throw new Error('Unable to connect to the Mandate database. Refresh the page and check your internet connection.');
  })();
  async function actor(){
    await ready;
    const user=window.firebaseAuth?.currentUser || window.firebase?.auth?.().currentUser;
    if(!user?.uid)throw new Error('Sign in is required.');
    const profile=(await db.collection('user_profiles').doc(user.uid).get()).data();
    const staffId=profile?.staff_id;
    const staff=staffId ? (await db.collection('staff').doc(staffId).get()).data() || (await db.collection('login_accounts').doc(staffId).get()).data() : null;
    return {uid:user.uid,email:user.email||'',name:staff?.name||profile?.name||user.displayName||'Authorised user'};
  }
  async function put(record){
    await ready;
    const user=await actor();
    const ref=db.collection('mandates').doc(record.id);
    await db.runTransaction(async tx=>{
      const current=await tx.get(ref);
      if(current.exists && current.data().submittedByUid && current.data().submittedByUid !== user.uid)throw new Error('You can only update mandates you submitted.');
      const number=String(record.accountNumber||'').trim();
      if(!/^[0-9]{10}$/.test(number))throw new Error('Account number must contain exactly 10 digits.');
      const key=db.collection('mandate_accounts').doc(number),claim=await tx.get(key);
      if(claim.exists&&claim.data().mandateId!==record.id)throw new Error('This account number already has a mandate. Open the existing record.');
      const oldNumber=current.data()?.accountNumber;
      let oldKey,oldClaim;
      if(oldNumber&&oldNumber!==number){oldKey=db.collection('mandate_accounts').doc(oldNumber);oldClaim=await tx.get(oldKey);}
      tx.set(key,{mandateId:record.id});
      if(oldClaim?.data()?.mandateId===record.id)tx.delete(oldKey);
      tx.set(ref,{...record,submittedByUid:user.uid,submittedByEmail:user.email,submittedByName:user.name,submittedAt:current.data()?.submittedAt||new Date().toISOString()},{merge:true});
    });
  }
  async function subscribe(callback,onError,{ownerOnly=false}={}){
    try{
      await ready;
      const user=window.firebaseAuth?.currentUser || window.firebase?.auth?.().currentUser;
      if(ownerOnly&&!user?.uid)throw new Error('Sign in to view your mandate submissions.');
      const query=ownerOnly ? db.collection('mandates').where('submittedByUid','==',user.uid) : db.collection('mandates');
      return query.onSnapshot(snapshot=>callback(snapshot.docs.map(doc=>({...doc.data(),id:doc.id}))),onError);
    }catch(error){onError(error);}
  }
  async function decide(id,status,complianceNote,rejectionReasons=[],rejectionAdditionalNote=''){
    await ready;
    const reviewer=await actor();
    await db.runTransaction(async tx=>{
      const ref=db.collection('mandates').doc(id),snap=await tx.get(ref);
      if(!snap.exists||snap.data().status!=='pending')throw new Error('This mandate has already been reviewed. Refresh and check its status.');
      tx.update(ref,{status,complianceNote,rejectionReasons:status==='returned'?rejectionReasons:[],rejectionAdditionalNote:status==='returned'?rejectionAdditionalNote:'',reviewedByUid:reviewer.uid,reviewedByEmail:reviewer.email,reviewedByName:reviewer.name,reviewedAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
    });
  }
  async function subscribeRejectionReasons(callback,onError){
    try{
      await ready;
      return db.collection('mandate_settings').doc('rejection_reasons').onSnapshot(snapshot=>callback(snapshot.data()?.reasons || []),onError);
    }catch(error){onError(error);}
  }
  async function addRejectionReason(value){
    const reason=String(value||'').trim().replace(/^\S/u, first=>first.toUpperCase());
    if(!reason)throw new Error('Enter a rejection reason.');
    if(reason.length>500)throw new Error('Keep the reason within 500 characters.');
    const user=await actor();
    const ref=db.collection('mandate_settings').doc('rejection_reasons');
    return db.runTransaction(async tx=>{
      const snapshot=await tx.get(ref);
      const reasons=snapshot.data()?.reasons || [];
      const existing=reasons.find(item=>item.toLowerCase()===reason.toLowerCase());
      if(existing)return existing;
      tx.set(ref,{reasons:[...reasons,reason],updatedByUid:user.uid,updatedAt:new Date().toISOString()},{merge:true});
      return reason;
    });
  }
  window.mandateStore={put,subscribe,decide,subscribeRejectionReasons,addRejectionReason};
})();
