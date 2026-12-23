const {onCall,HttpsError}=require('firebase-functions/v2/https');
const {defineSecret}=require('firebase-functions/params');
const {getFirestore}=require('firebase-admin/firestore');
const key=defineSecret('PAYSTACK_SECRET_KEY');
let bankCache;
async function paystack(path){
  const secret=String(key.value()||'').trim();
  if(!/^sk_(live|test)_[A-Za-z0-9]+$/.test(secret))throw new HttpsError('failed-precondition','The saved Paystack secret key is missing or malformed. Update PAYSTACK_SECRET_KEY and redeploy the lookup function.');
  let response;
  try{response=await fetch('https://api.paystack.co'+path,{headers:{Authorization:'Bearer '+secret},signal:AbortSignal.timeout(12000)});}catch(error){throw new HttpsError('unavailable','Account lookup timed out. Please try again.');}
  const body=await response.json().catch(()=>({}));
  if(!response.ok||!body.status)throw new HttpsError('failed-precondition',response.status===401?'Paystack rejected the saved secret key. Update PAYSTACK_SECRET_KEY with the current key and redeploy the lookup function.':'Unable to resolve this account. Check the account number or try again.');
  return body;
}
async function bankCode(){
  if(bankCache&&bankCache.expires>Date.now())return bankCache.code;
  let cursor='';
  for(let page=0;page<15;page++){
    const data=await paystack('/bank?country=nigeria&perPage=100&use_cursor=true'+(cursor?'&next='+encodeURIComponent(cursor):''));
    const matches=(data.data||[]).filter(bank=>bank.active!==false&&/^(cooperative mortgage bank(?: limited| ltd)?|cmb(?:ank)?(?: mortgage bank)?(?: limited| ltd)?)$/i.test(String(bank.name).trim()));
    if(matches.length===1){bankCache={code:String(matches[0].code),expires:Date.now()+3600000};return bankCache.code;}
    if(matches.length>1)break;
    const next=data.meta?.next;
    if(!next||next===cursor)break;
    cursor=next;
  }
  throw new HttpsError('failed-precondition','CMBank could not be identified in the supported bank list. Contact Support.');
}
exports.resolveMandateAccount=onCall({secrets:[key],timeoutSeconds:60},async request=>{
  if(!request.auth?.token?.email)throw new HttpsError('unauthenticated','Sign in before looking up an account.');
  const number=String(request.data?.accountNumber||'').trim();
  if(!/^\d{10}$/.test(number))throw new HttpsError('invalid-argument','Enter a 10-digit account number.');
  const db=getFirestore();
  const access=await db.collection('app_access').where('email','==',request.auth.token.email).get();
  if(access.size!==1)throw new HttpsError('permission-denied','Mandate access required.');
  const row=access.docs[0].data();
  if(row.status!=='active'||!row.apps?.includes('mandate')||!['cso','compliance'].includes(row.roles?.mandate))throw new HttpsError('permission-denied','Mandate access required.');
  const limit=db.collection('account_lookup_limits').doc(request.auth.uid);
  await db.runTransaction(async tx=>{const old=(await tx.get(limit)).data();const now=Date.now();const fresh=!old||now-old.start>=60000;const count=fresh?0:old.count;if(count>=15)throw new HttpsError('resource-exhausted','Too many lookups. Please wait a minute.');tx.set(limit,{start:fresh?now:old.start,count:count+1});});
  const code=await bankCode();
  const result=await paystack('/bank/resolve?account_number='+encodeURIComponent(number)+'&bank_code='+encodeURIComponent(code));
  if(!result.data?.account_name||result.data.account_number!==number)throw new HttpsError('not-found','No matching account was found.');
  return {accountNumber:number,accountName:result.data.account_name};
});
