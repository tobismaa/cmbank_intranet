/* Persist unsubmitted files locally; submitted files use the document service. */
window.ScheduleDraftFiles = (() => {
  let opening;
  function database() {
    if (!opening) opening = new Promise((resolve,reject)=>{
      const request=indexedDB.open('cmbank-voucher-schedule-drafts',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('files',{keyPath:'key'});
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    }).catch(error=>{opening=null;throw error;});
    return opening;
  }
  async function request(owner,id,mode,operation) {
    if(!owner)throw Error('Sign in before attaching files.');
    const db=await database();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('files',mode), store=tx.objectStore('files');
      const result=operation(store,`${owner}:${id}`);
      tx.oncomplete=()=>resolve(result.result);
      tx.onerror=()=>reject(tx.error);
      tx.onabort=()=>reject(tx.error || Error('Unable to save the draft file.'));
    });
  }
  async function save(file,owner) {
    if(file.size>10*1024*1024)throw Error(`${file.name} is larger than 10 MB.`);
    const id=crypto.randomUUID();
    await request(owner,id,'readwrite',(store,key)=>store.put({key,file,createdAt:Date.now()}));
    return {file,draftFileId:id};
  }
  async function restore(items,owner) {
    return Promise.all((items || []).map(async item=>{
      if(!item.draftFileId)throw Error('A draft attachment could not be restored. Please select that file again.');
      const saved=await request(owner,item.draftFileId,'readonly',(store,key)=>store.get(key));
      if(!saved?.file)throw Error(`Draft attachment ${item.name || ''} is missing from this browser. Please select it again.`);
      return {file:saved.file,draftFileId:item.draftFileId};
    }));
  }
  function remove(id,owner) {return request(owner,id,'readwrite',(store,key)=>store.delete(key));}
  return {save,restore,remove};
})();
