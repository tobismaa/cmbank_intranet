(() => {
  const normalize = value => String(value || '').trim().replace(/\s+/g,' ').toUpperCase();
  window.withPostingReferences = async (collection, id, references, write) => {
    const keys = references.map(normalize);
    if (keys.some(key => !key)) throw Error('Enter a posting reference for every transaction.');
    if (new Set(keys).size !== keys.length) throw Error('Each transaction must have a different posting reference.');
    // Include older posted records that predate the reference registry.
    const snapshots = await Promise.all(['vouchers','schedules'].map(name => db.collection(name).get()));
    snapshots.forEach((snapshot,index) => snapshot.docs.forEach(doc => {
      const name = ['vouchers','schedules'][index];
      if (name === collection && doc.id === id) return;
      const data = doc.data();
      const used = [data.referenceNumber,data.settlementReferenceNumber,...(data.referenceNumbers || []),...(data.entries || []).map(entry=>entry.referenceNumber)].filter(Boolean).map(normalize);
      const duplicate = used.find(reference=>keys.includes(reference));
      if (duplicate) throw Error('Posting reference "' + duplicate + '" is already used by another transaction. Enter a unique reference.');
    }));
    const refs = await Promise.all(keys.map(async key => {
      const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));
      const encoded = Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
      return db.collection('voucher_posting_references').doc(encoded);
    }));
    await db.runTransaction(async tx => {
      const locks = await Promise.all(refs.map(ref=>tx.get(ref)));
      locks.forEach((lock,i)=>{
        const owner = lock.data();
        if (owner && (owner.collection !== collection || owner.recordId !== id || owner.entryIndex !== i)) throw Error('Posting reference "'+keys[i]+'" is already used by another transaction.');
      });
      await write(tx);
      refs.forEach((ref,i)=>tx.set(ref,{reference:keys[i],collection,recordId:id,entryIndex:i,createdAt:firebase.firestore.FieldValue.serverTimestamp()}));
    });
  };
})();
