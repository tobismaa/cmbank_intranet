const {onCall,HttpsError}=require('firebase-functions/v2/https');
const {getAuth}=require('firebase-admin/auth');
const {getFirestore}=require('firebase-admin/firestore');
async function isSupportCaller(request){
  const db=getFirestore();
  const email=String(request.auth.token?.email||'').trim().toLowerCase();
  const claim=String(request.auth.token?.user_type||'').toLowerCase();
  const profile=(await db.collection('user_profiles').doc(request.auth.uid).get()).data();
  const role=String(profile?.user_type||'').toLowerCase();
  const ok=['support','admin','super_admin'];
  return email==='naniadezz@gmail.com'||ok.includes(claim)||ok.includes(role)?(role||claim||(email==='naniadezz@gmail.com'?'super_admin':'')):'';
}exports.assignStaffSupport=onCall(async request=>{
  if(!request.auth)throw new HttpsError('unauthenticated','Sign in required.');
  const db=getFirestore(),auth=getAuth();
  const caller=(await db.collection('user_profiles').doc(request.auth.uid).get()).data();
  const callerStaff=caller?.staff_id ? (await db.collection('staff').doc(caller.staff_id).get()).data() : null;
  // Match the designated platform owner already recognised by the login page.
  // Read identity from Firebase Auth, never from the submitted request data.
  const identity=await auth.getUser(request.auth.uid);
  const isPlatformOwner=!identity.disabled && String(identity.email||'').trim().toLowerCase()==='naniadezz@gmail.com';
  const callerRole=String(caller?.user_type||'').trim().toLowerCase();
  const staffRole=String(callerStaff?.user_type||'').trim().toLowerCase();
  if(!isPlatformOwner && callerRole!=='super_admin' && !(callerRole==='admin' && staffRole==='super_admin'))throw new HttpsError('permission-denied','Only Super Admin can assign Support access.');
  const enabled=request.data?.enabled ?? true;
  if(typeof enabled!=='boolean')throw new HttpsError('invalid-argument','Invalid Support access setting.');
  const staffId=request.data?.staffId;
  if(typeof staffId!=='string'||!staffId||staffId.includes('/'))throw new HttpsError('invalid-argument','Select a staff member.');
  let ref=db.collection('staff').doc(staffId),snap=await ref.get();
  if(!snap.exists){ref=db.collection('login_accounts').doc(staffId);snap=await ref.get();}
  if(!snap.exists)throw new HttpsError('not-found','Staff member not found.');
  const staff=snap.data();
  if(['admin','super_admin'].includes(staff.user_type))throw new HttpsError('failed-precondition','Administrator accounts cannot be converted to Support.');
  let user;
  try{user=await auth.getUserByEmail(staff.email);}catch(error){if(error.code==='auth/user-not-found')throw new HttpsError('failed-precondition','Create login access for this staff member first.');throw error;}
  if(!enabled && staff.user_type!=='support' && staff.support_enabled!==true)throw new HttpsError('failed-precondition','This user does not have Support access.');
  const access=(await db.collection('app_access').doc(staffId).get()).data();
  const userType=enabled ? 'support' : (access?.roles?.hr==='hr' ? 'hr' : 'staff');
  await auth.setCustomUserClaims(user.uid,{...user.customClaims,staff_id:staffId,user_type:userType,support_enabled:enabled});
  const batch=db.batch();
  batch.update(ref,{user_type:userType,support_enabled:enabled,updated_at:new Date().toISOString(),support_assigned_by:request.auth.uid});
  batch.set(db.collection('user_profiles').doc(user.uid),{staff_id:staffId,email:staff.email,user_type:userType,support_enabled:enabled},{merge:true});
  await batch.commit();
  return {ok:true};
});
exports.updateSupportManagedUser=onCall(async request=>{
  if(!request.auth)throw new HttpsError('unauthenticated','Sign in required.');
  const db=getFirestore(),auth=getAuth();
  const caller={user_type:await isSupportCaller(request)};
  if(!caller.user_type)throw new HttpsError('permission-denied','Support access required.');
  const {staffId,name,status,roles}=request.data||{};
  if(typeof staffId!=='string'||!staffId||staffId.includes('/')||typeof name!=='string'||!name.trim()||name.length>200||!['active','suspended'].includes(status)||!roles||typeof roles!=='object'||Array.isArray(roles))throw new HttpsError('invalid-argument','Check the name, status and roles.');
  const allowed={hr:['staff','hr'],voucher:['requester','operations','fincon','iad','coo','treasury','all'],assets:['staff','manager'],mandate:['cso','compliance'],fms:['staff','manager'],loans:['borrower','credit']};
  if(Object.entries(roles).some(([app,role])=>!allowed[app]?.includes(role)))throw new HttpsError('invalid-argument','Invalid application role.');
  let ref=db.collection('staff').doc(staffId),snap=await ref.get();
  if(!snap.exists){ref=db.collection('login_accounts').doc(staffId);snap=await ref.get();}
  if(!snap.exists)throw new HttpsError('not-found','User not found.');
  const staff=snap.data();
  if((String(staff.email||'').trim().toLowerCase()==='naniadezz@gmail.com'||String(staff.user_type||'').toLowerCase()==='super_admin')&&caller.user_type==='support')throw new HttpsError('permission-denied','Only a super administrator can manage Super Admin accounts.');
  let target=null;
  try{target=await auth.getUserByEmail(staff.email);}catch(error){if(error.code!=='auth/user-not-found')throw error;}
  if(target?.uid===request.auth.uid&&status!=='active')throw new HttpsError('failed-precondition','You cannot deactivate your own account.');
  if(target){await auth.updateUser(target.uid,{displayName:name.trim(),disabled:status!=='active'});if(status!=='active')await auth.revokeRefreshTokens(target.uid);}
  const batch=db.batch(),updated_at=new Date().toISOString();
  batch.update(ref,{name:name.trim(),status,updated_at});
  batch.set(db.collection('app_access').doc(staffId),{staff_id:staffId,email:staff.email,apps:Object.keys(roles),roles,status,updated_at,updated_by:request.auth.uid},{mergeFields:['staff_id','email','apps','roles','status','updated_at','updated_by']});
  if(target)batch.set(db.collection('user_profiles').doc(target.uid),{name:name.trim(),status},{merge:true});
  await batch.commit();
  return {ok:true};
});
exports.createSupportManagedUser=(sendWelcome,secrets)=>onCall({secrets},async request=>{
  if(!request.auth)throw new HttpsError('unauthenticated','Sign in required.');
  const db=getFirestore();
  if(!await isSupportCaller(request))throw new HttpsError('permission-denied','Support access required.');
  const {name,email,password,roles={},voucherDepartmentId=''}=request.data||{};
  if(typeof name!=='string'||!name.trim()||typeof email!=='string'||!email.includes('@')||typeof password!=='string'||password.length<8)throw new HttpsError('invalid-argument','Enter name, email and a password of at least eight characters.');
  const allowed={hr:['staff','hr'],voucher:['requester','operations','fincon','iad','coo','treasury','all'],assets:['staff','manager'],mandate:['cso','compliance'],fms:['staff','manager'],loans:['borrower','credit']};
  const entries=Object.entries(roles);
  if(!entries.length||entries.some(([app,role])=>!allowed[app]?.includes(role)))throw new HttpsError('invalid-argument','Select at least one app and a valid role.');
  let voucherDepartment=null;
  if(roles.voucher&&voucherDepartmentId){
    if(typeof voucherDepartmentId!=='string'||!voucherDepartmentId||voucherDepartmentId.includes('/'))throw new HttpsError('invalid-argument','Select an E-Voucher department.');
    const departmentSnap=await db.collection('voucher_departments').doc(voucherDepartmentId).get();
    voucherDepartment=departmentSnap.data();
    if(!departmentSnap.exists||voucherDepartment.active===false)throw new HttpsError('failed-precondition','The selected E-Voucher department is unavailable.');
  }
  const normalized=email.trim().toLowerCase();
  const existing=await db.collection('staff').where('email','==',normalized).limit(1).get();
  if(!existing.empty)throw new HttpsError('already-exists','This user exists. Use Manage roles instead.');
  let user;
  try{user=await getAuth().createUser({email:normalized,password,displayName:name.trim()});}catch(error){if(error.code==='auth/email-already-exists')throw new HttpsError('already-exists','This login already exists. Use Manage roles instead.');throw error;}
  const staff=db.collection('login_accounts').doc(user.uid);
  try{
    const now=new Date().toISOString();
    const userType=roles.hr==='hr'?'hr':'staff';
    const profile={staff_id:staff.id,email:normalized,user_type:userType,organization_id:null,must_change_password:true};
    await getAuth().setCustomUserClaims(user.uid,{staff_id:staff.id,user_type:userType,organization_id:null});
    const batch=db.batch();
    batch.set(staff,{id:staff.id,name:name.trim(),email:normalized,user_type:userType,status:'active',organization_id:null,created_at:now,updated_at:now});
    batch.set(db.collection('user_profiles').doc(user.uid),profile);
    batch.set(db.collection('app_access').doc(staff.id),{staff_id:staff.id,email:normalized,apps:entries.map(([app])=>app),roles,status:'active',voucher_department_id:voucherDepartmentId||null,voucher_department_name:voucherDepartment?.name||null,created_at:now,updated_by:request.auth.uid});
    await batch.commit();
  }catch(error){await getAuth().deleteUser(user.uid);throw error;}
  // Email failure must not roll back an account whose records were committed.
  try {
    const delivery=await sendWelcome({recipients:[normalized],templateKey:'intranet_welcome',payload:{login_email:normalized,temporary_password:password,action_url:'https://app.cmbankrsa.com/'}});
    if(delivery?.ok!==true)throw new Error('Welcome email was not accepted.');
    return {ok:true,staffId:staff.id,emailSent:true};
  }catch(error){
    return {ok:true,staffId:staff.id,emailSent:false,message:'Account created, but the welcome email could not be sent. Do not create the account again.'};
  }
});
